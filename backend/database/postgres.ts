import pg from "pg";
import { resolveDatabaseTarget } from "./target.ts";

export type SqlExecutor = {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[]; rowCount?: number | null }>;
};

export type DbError = { code?: string; message: string };
export type DbResult<T = unknown> =
  | { data: T; error: null; count?: number | null }
  | { data: null; error: DbError; count?: number | null };

const POOL_KEY = Symbol.for("academy.pg-pool");
const IDENT_RE = /^[a-z_][a-z0-9_]*$/;
const TABLE_RETURNING_RPCS = new Set([
  "auth_list_staff",
  "auth_list_devices",
  "learning_progress",
  "notification_claim",
  "commerce_claim_jobs",
]);

type RelationSpec = {
  parentKey: string;
  foreignKey: string;
  singular?: boolean;
};

const RELATION_SPECS: Record<string, Record<string, RelationSpec>> = {
  courses: { modules: { parentKey: "id", foreignKey: "course_id" } },
  modules: { lessons: { parentKey: "id", foreignKey: "module_id" } },
  lessons: {
    lesson_assets: { parentKey: "id", foreignKey: "lesson_id", singular: true },
    lesson_resources: { parentKey: "id", foreignKey: "lesson_id" },
  },
  orders: {
    enrollments: { parentKey: "id", foreignKey: "order_id" },
    profiles: { parentKey: "user_id", foreignKey: "id", singular: true },
  },
  coupons: {
    coupon_redemptions: { parentKey: "id", foreignKey: "coupon_id" },
  },
};

function assertIdent(name: string, label: string): string {
  if (!IDENT_RE.test(name)) throw new Error(`Invalid SQL ${label}: ${name}`);
  return `"${name}"`;
}

function serializeValue(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return normalizeRow(value as Record<string, unknown>);
  }
  return value;
}

function normalizeRow<T extends Record<string, unknown>>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = normalizeValue(v);
  }
  return out as T;
}

function toDbError(error: unknown): DbError {
  const err = error as { code?: string; message?: string };
  return {
    ...(err?.code ? { code: String(err.code) } : {}),
    message: typeof err?.message === "string" ? err.message : "Database operation failed",
  };
}

export function getPostgresPool(): pg.Pool {
  const holder = globalThis as typeof globalThis & { [POOL_KEY]?: pg.Pool };
  if (holder[POOL_KEY]) return holder[POOL_KEY]!;
  const target = resolveDatabaseTarget(process.env);
  const pool = new pg.Pool({
    connectionString: target.connectionString,
    ssl: target.ssl,
    max: 25,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  pool.on("error", () => {
    /* Idle client error handled by pg.Pool reconnect on next query */
  });
  holder[POOL_KEY] = pool;
  return pool;
}

type ParsedEmbed = { table: string; select: string };

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      const piece = input.slice(start, i).trim();
      if (piece) parts.push(piece);
      start = i + 1;
    }
  }
  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseSelect(rawSelect: string): { columns: string[]; embeds: ParsedEmbed[] } {
  const columns: string[] = [];
  const embeds: ParsedEmbed[] = [];
  for (const part of splitTopLevelComma(rawSelect)) {
    const paren = part.indexOf("(");
    if (paren > 0 && part.endsWith(")")) {
      const table = part.slice(0, paren).trim();
      const inner = part.slice(paren + 1, -1).trim();
      assertIdent(table, "relation");
      embeds.push({ table, select: inner });
    } else if (part === "*") {
      columns.push("*");
    } else {
      assertIdent(part, "column");
      columns.push(`"${part}"`);
    }
  }
  return { columns: columns.length ? columns : ["*"], embeds };
}

type FilterClause =
  | { op: "cmp"; col: string; sqlOp: string; val: unknown }
  | { op: "is"; col: string; val: null | boolean }
  | { op: "not"; col: string; innerOp: string; val: unknown }
  | { op: "in"; col: string; values: unknown[] };

type Mode = "select" | "insert" | "update" | "upsert" | "delete";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
class PgQueryBuilder<Row = Record<string, any>, Out = Row[]> implements PromiseLike<DbResult<Out>> {
  private executor: SqlExecutor;
  private table: string;
  private mode: Mode = "select";
  private rawSelect = "*";
  private countMode: "exact" | null = null;
  private returnAfterMutation = false;
  private payload: object | object[] | null = null;
  private conflictCols: string[] = [];
  private filters: FilterClause[] = [];
  private orders: { col: string; ascending: boolean }[] = [];
  private offsetVal: number | null = null;
  private limitVal: number | null = null;
  private expectSingle: "single" | "maybeSingle" | null = null;

  constructor(executor: SqlExecutor, table: string) {
    assertIdent(table, "table");
    this.executor = executor;
    this.table = table;
  }

  select(columns = "*", options?: { count?: "exact" }) {
    if (this.mode === "select") {
      this.rawSelect = columns;
      this.countMode = options?.count ?? null;
    } else {
      this.rawSelect = columns;
      this.returnAfterMutation = true;
    }
    return this;
  }

  insert(values: object | object[]) {
    this.mode = "insert";
    this.payload = values;
    return this;
  }

  update(values: object) {
    this.mode = "update";
    this.payload = values;
    return this;
  }

  upsert(values: object | object[], options?: { onConflict?: string }) {
    this.mode = "upsert";
    this.payload = values;
    this.conflictCols = (options?.onConflict ?? "id")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return this;
  }

  delete() {
    this.mode = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ op: "cmp", col, sqlOp: "=", val });
    return this;
  }
  neq(col: string, val: unknown) {
    this.filters.push({ op: "cmp", col, sqlOp: "<>", val });
    return this;
  }
  gt(col: string, val: unknown) {
    this.filters.push({ op: "cmp", col, sqlOp: ">", val });
    return this;
  }
  gte(col: string, val: unknown) {
    this.filters.push({ op: "cmp", col, sqlOp: ">=", val });
    return this;
  }
  lt(col: string, val: unknown) {
    this.filters.push({ op: "cmp", col, sqlOp: "<", val });
    return this;
  }
  lte(col: string, val: unknown) {
    this.filters.push({ op: "cmp", col, sqlOp: "<=", val });
    return this;
  }
  ilike(col: string, val: string) {
    this.filters.push({ op: "cmp", col, sqlOp: "ILIKE", val });
    return this;
  }
  is(col: string, val: null | boolean) {
    this.filters.push({ op: "is", col, val });
    return this;
  }
  not(col: string, innerOp: string, val: unknown) {
    this.filters.push({ op: "not", col, innerOp, val });
    return this;
  }
  in(col: string, values: unknown[]) {
    this.filters.push({ op: "in", col, values });
    return this;
  }
  order(col: string, options?: { ascending?: boolean }) {
    assertIdent(col, "order column");
    this.orders.push({ col, ascending: options?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.limitVal = Math.max(0, Math.floor(n));
    return this;
  }
  range(from: number, to: number) {
    const start = Math.max(0, Math.floor(from));
    const end = Math.max(start, Math.floor(to));
    this.offsetVal = start;
    this.limitVal = end - start + 1;
    return this;
  }
  single(): PgQueryBuilder<Row, Row> {
    this.expectSingle = "single";
    return this as unknown as PgQueryBuilder<Row, Row>;
  }
  maybeSingle(): PgQueryBuilder<Row, Row | null> {
    this.expectSingle = "maybeSingle";
    return this as unknown as PgQueryBuilder<Row, Row | null>;
  }

  then<TResult1 = DbResult<Out>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<Out>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }

  private buildWhere(params: unknown[]): string {
    if (!this.filters.length) return "";
    const parts: string[] = [];
    for (const f of this.filters) {
      const qCol = assertIdent(f.col, "filter column");
      if (f.op === "cmp") {
        params.push(serializeValue(f.val));
        parts.push(`${qCol} ${f.sqlOp} $${params.length}`);
      } else if (f.op === "is") {
        if (f.val === null) parts.push(`${qCol} IS NULL`);
        else parts.push(`${qCol} IS ${f.val ? "TRUE" : "FALSE"}`);
      } else if (f.op === "not") {
        if (f.innerOp === "is" && f.val === null) {
          parts.push(`${qCol} IS NOT NULL`);
        } else {
          params.push(serializeValue(f.val));
          const sqlOp = f.innerOp === "eq" ? "<>" : f.innerOp === "ilike" ? "NOT ILIKE" : "<>";
          parts.push(`${qCol} ${sqlOp} $${params.length}`);
        }
      } else if (f.op === "in") {
        if (!f.values.length) {
          parts.push("FALSE");
        } else {
          const placeholders = f.values.map((v) => {
            params.push(serializeValue(v));
            return `$${params.length}`;
          });
          parts.push(`${qCol} IN (${placeholders.join(",")})`);
        }
      }
    }
    return ` WHERE ${parts.join(" AND ")}`;
  }

  private async hydrateEmbeds(
    parentTable: string,
    rows: Record<string, unknown>[],
    embeds: ParsedEmbed[],
  ): Promise<Record<string, unknown>[]> {
    if (!embeds.length || !rows.length) return rows;
    const specs = RELATION_SPECS[parentTable] ?? {};
    for (const embed of embeds) {
      const spec = specs[embed.table];
      if (!spec) throw new Error(`Unsupported embedded relation ${parentTable}.${embed.table}`);
      const parentIds = [...new Set(rows.map((r) => r[spec.parentKey]).filter((v) => v != null))];
      const parsedChild = parseSelect(embed.select);
      const childCols = [...parsedChild.columns];
      if (!childCols.includes("*") && !childCols.includes(`"${spec.foreignKey}"`)) {
        childCols.push(`"${spec.foreignKey}"`);
      }
      let childRows: Record<string, unknown>[] = [];
      if (parentIds.length) {
        const params: unknown[] = [];
        const ph = parentIds.map((id) => {
          params.push(id);
          return `$${params.length}`;
        });
        const sql = `SELECT ${childCols.join(",")} FROM public.${assertIdent(embed.table, "table")} WHERE ${assertIdent(spec.foreignKey, "column")} IN (${ph.join(",")})`;
        const res = await this.executor.query(sql, params);
        childRows = res.rows.map((r) => normalizeRow(r));
        if (parsedChild.embeds.length) {
          childRows = await this.hydrateEmbeds(embed.table, childRows, parsedChild.embeds);
        }
      }
      const grouped = new Map<unknown, Record<string, unknown>[]>();
      for (const child of childRows) {
        const key = child[spec.foreignKey];
        const bucket = grouped.get(key) ?? [];
        bucket.push(child);
        grouped.set(key, bucket);
      }
      for (const row of rows) {
        const matches = grouped.get(row[spec.parentKey]) ?? [];
        row[embed.table] = spec.singular ? (matches[0] ?? null) : matches;
      }
    }
    return rows;
  }

  private finalize(rows: Record<string, unknown>[], count: number | null): DbResult<Out> {
    if (this.expectSingle === "single") {
      if (rows.length !== 1) {
        return {
          data: null,
          error: { code: "PGRST116", message: "Expected a single matching row." },
          count,
        };
      }
      return { data: rows[0] as Out, error: null, count };
    }
    if (this.expectSingle === "maybeSingle") {
      if (rows.length > 1) {
        return {
          data: null,
          error: { code: "PGRST116", message: "Expected at most one matching row." },
          count,
        };
      }
      return { data: (rows[0] ?? null) as Out, error: null, count };
    }
    return { data: rows as Out, error: null, count };
  }

  private async execute(): Promise<DbResult<Out>> {
    try {
      const qTable = assertIdent(this.table, "table");

      if (this.mode === "select") {
        const parsed = parseSelect(this.rawSelect);
        const selectCols = [...parsed.columns];
        const specs = RELATION_SPECS[this.table] ?? {};
        for (const embed of parsed.embeds) {
          const spec = specs[embed.table];
          if (spec && !selectCols.includes("*") && !selectCols.includes(`"${spec.parentKey}"`)) {
            selectCols.push(`"${spec.parentKey}"`);
          }
        }
        const params: unknown[] = [];
        const whereSql = this.buildWhere(params);
        const orderSql = this.orders.length
          ? ` ORDER BY ${this.orders.map((o) => `${assertIdent(o.col, "order")} ${o.ascending ? "ASC" : "DESC"}`).join(", ")}`
          : "";
        const limitSql = this.limitVal !== null ? ` LIMIT ${this.limitVal}` : "";
        const offsetSql = this.offsetVal !== null ? ` OFFSET ${this.offsetVal}` : "";
        const dataSql = `SELECT ${selectCols.join(",")} FROM public.${qTable}${whereSql}${orderSql}${limitSql}${offsetSql}`;

        const dataPromise = this.executor.query(dataSql, params);
        let count: number | null = null;
        if (this.countMode === "exact") {
          const countParams: unknown[] = [];
          const countWhere = this.buildWhere(countParams);
          const countRes = await this.executor.query<{ count: string | number }>(
            `SELECT count(*)::bigint AS count FROM public.${qTable}${countWhere}`,
            countParams,
          );
          count = Number(countRes.rows[0]?.count ?? 0);
        }
        const res = await dataPromise;
        let rows = res.rows.map((r) => normalizeRow(r));
        if (parsed.embeds.length) {
          rows = await this.hydrateEmbeds(this.table, rows, parsed.embeds);
        }
        return this.finalize(rows, count);
      }

      if (this.mode === "insert" || this.mode === "upsert") {
        const list = (Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]) as Record<
          string,
          unknown
        >[];
        if (!list.length) return { data: [] as unknown as Out, error: null };
        const keys = [...new Set(list.flatMap((row) => Object.keys(row)))];
        for (const k of keys) assertIdent(k, "column");
        const params: unknown[] = [];
        const tuples = list.map((row) => {
          const placeholders = keys.map((k) => {
            params.push(serializeValue(row[k]));
            return `$${params.length}`;
          });
          return `(${placeholders.join(",")})`;
        });
        let conflictSql = "";
        if (this.mode === "upsert") {
          const conflictQuoted = this.conflictCols.map((c) => assertIdent(c, "conflict column"));
          const updateKeys = keys.filter((k) => !this.conflictCols.includes(k));
          conflictSql = updateKeys.length
            ? ` ON CONFLICT (${conflictQuoted.join(",")}) DO UPDATE SET ${updateKeys.map((k) => `${assertIdent(k, "column")} = EXCLUDED.${assertIdent(k, "column")}`).join(", ")}`
            : ` ON CONFLICT (${conflictQuoted.join(",")}) DO NOTHING`;
        }
        const returningSql =
          this.returnAfterMutation || this.expectSingle
            ? ` RETURNING ${parseSelect(this.rawSelect).columns.join(",")}`
            : "";
        const sql = `INSERT INTO public.${qTable} (${keys.map((k) => assertIdent(k, "column")).join(",")}) VALUES ${tuples.join(",")}${conflictSql}${returningSql}`;
        const res = await this.executor.query(sql, params);
        const rows = res.rows.map((r) => normalizeRow(r));
        if (!returningSql) return { data: null as Out, error: null };
        return this.finalize(rows, null);
      }

      if (this.mode === "update") {
        const values = (this.payload ?? {}) as Record<string, unknown>;
        const entries = Object.entries(values).filter(([, v]) => v !== undefined);
        if (!entries.length) return { data: [] as unknown as Out, error: null };
        const params: unknown[] = [];
        const assignments = entries.map(([k, v]) => {
          const qCol = assertIdent(k, "column");
          params.push(serializeValue(v));
          return `${qCol} = $${params.length}`;
        });
        const whereSql = this.buildWhere(params);
        const returningSql =
          this.returnAfterMutation || this.expectSingle
            ? ` RETURNING ${parseSelect(this.rawSelect).columns.join(",")}`
            : "";
        const sql = `UPDATE public.${qTable} SET ${assignments.join(", ")}${whereSql}${returningSql}`;
        const res = await this.executor.query(sql, params);
        const rows = res.rows.map((r) => normalizeRow(r));
        if (!returningSql) return { data: null as Out, error: null };
        return this.finalize(rows, null);
      }

      const params: unknown[] = [];
      const whereSql = this.buildWhere(params);
      const returningSql =
        this.returnAfterMutation || this.expectSingle
          ? ` RETURNING ${parseSelect(this.rawSelect).columns.join(",")}`
          : "";
      const sql = `DELETE FROM public.${qTable}${whereSql}${returningSql}`;
      const res = await this.executor.query(sql, params);
      const rows = res.rows.map((r) => normalizeRow(r));
      if (!returningSql) return { data: null as Out, error: null };
      return this.finalize(rows, null);
    } catch (error) {
      return { data: null, error: toDbError(error), count: null };
    }
  }
}

export type DbAdminClient = ReturnType<typeof createPgAdminClient>;

export function createPgAdminClient(executor?: SqlExecutor) {
  const getExecutor = (): SqlExecutor => executor ?? getPostgresPool();
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    from<Row = any>(table: string) {
      return new PgQueryBuilder<Row, Row[]>(getExecutor(), table);
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async rpc<Result = any>(
      fn: string,
      args: Record<string, unknown> = {},
    ): Promise<DbResult<Result>> {
      try {
        assertIdent(fn, "function");
        const entries = Object.entries(args);
        const params: unknown[] = [];
        const namedArgs = entries
          .map(([k, v]) => {
            assertIdent(k, "argument");
            params.push(serializeValue(v));
            return `${k} => $${params.length}`;
          })
          .join(", ");
        const exec = getExecutor();
        if (TABLE_RETURNING_RPCS.has(fn)) {
          const res = await exec.query(`SELECT * FROM public."${fn}"(${namedArgs})`, params);
          return { data: res.rows.map((r) => normalizeRow(r)) as Result, error: null };
        }
        const res = await exec.query<{ result: Result }>(
          `SELECT public."${fn}"(${namedArgs}) AS result`,
          params,
        );
        const raw = res.rows[0]?.result;
        return { data: (raw === undefined ? null : normalizeValue(raw)) as Result, error: null };
      } catch (error) {
        return { data: null, error: toDbError(error) };
      }
    },
    auth: {
      admin: {
        async getUserById(id: string) {
          try {
            const res = await getExecutor().query<{
              id: string;
              email: string | null;
              email_confirmed_at: string | Date | null;
              raw_user_meta_data: Record<string, unknown>;
            }>(
              "SELECT id, email, email_confirmed_at, raw_user_meta_data FROM auth.users WHERE id = $1",
              [id],
            );
            if (!res.rows.length) {
              return { data: { user: null }, error: { message: "User not found" } };
            }
            const user = normalizeRow(res.rows[0]);
            return { data: { user }, error: null };
          } catch (error) {
            return { data: { user: null }, error: toDbError(error) };
          }
        },
      },
    },
  };
}
