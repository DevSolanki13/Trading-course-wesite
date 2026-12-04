import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { hashPassword, verifyPassword } from "../auth/password.ts";
import { localDatabase } from "./database.ts";
import type { PurchaseUser } from "../../shared/purchase.ts";
export const LOCAL_SESSION_COOKIE = "mm_local_session";
const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");
export async function localSession(token: string | undefined): Promise<PurchaseUser | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const db = await localDatabase();
  return (
    (
      await db.query<PurchaseUser>(
        "select p.id,p.full_name as name,u.email,p.role,p.phone from local_auth.sessions s join profiles p on p.id=s.user_id join auth.users u on u.id=p.id where token_hash=$1 and expires_at>now()and not p.blocked",
        [digest(token)],
      )
    ).rows[0] ?? null
  );
}

export async function localUpdateProfile(userId: string, name: string, phone?: string | null) {
  const db = await localDatabase();
  await db.query("update profiles set full_name=$1, phone=$2 where id=$3", [
    name,
    phone || null,
    userId,
  ]);
}

export async function localUpdatePassword(
  userId: string,
  currentPassword?: string,
  newPassword?: string,
) {
  const db = await localDatabase();
  const row = (
    await db.query<{ id: string; password_hash: string }>(
      "select id, password_hash from local_auth.credentials where id=$1",
      [userId],
    )
  ).rows[0];
  if (!row) throw Object.assign(new Error("User credentials not found."), { status: 404 });
  if (currentPassword) {
    const valid = await verifyPassword(currentPassword, row.password_hash);
    if (!valid)
      throw Object.assign(new Error("Your current password was not accepted."), { status: 400 });
  }
  const passwordHash = await hashPassword(newPassword!, 12);
  await db.query("update local_auth.credentials set password_hash=$1 where id=$2", [
    passwordHash,
    userId,
  ]);
}
export async function localRateLimit(key: string) {
  const db = await localDatabase();
  const r = await db.query<{ attempts: number }>(
    "insert into local_auth.limits values($1,1,now()+interval '15 minutes')on conflict(key)do update set attempts=case when local_auth.limits.expires_at<now()then 1 else local_auth.limits.attempts+1 end,expires_at=case when local_auth.limits.expires_at<now()then now()+interval '15 minutes'else local_auth.limits.expires_at end returning attempts",
    [digest(key)],
  );
  if (r.rows[0].attempts > 10)
    throw Object.assign(new Error("Too many attempts. Please wait before trying again."), {
      status: 429,
    });
}
export async function localSignIn(email: string, password: string, remember = false) {
  const db = await localDatabase();
  const row = (
    await db.query<{ id: string; password_hash: string }>(
      "select id,password_hash from local_auth.credentials where email=$1",
      [email],
    )
  ).rows[0];
  // Compare even for unknown addresses to avoid an immediate timing distinction.
  const valid = await verifyPassword(
    password,
    row?.password_hash ?? "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5RbbA6IFo2BR0Wv.KFNAGC2Q5qRfK3G",
  );
  if (!row || !valid)
    throw Object.assign(new Error("Email or password is incorrect."), { status: 401 });
  const token = randomBytes(32).toString("hex");
  await db.query(
    `insert into local_auth.sessions values($1,$2,now()+interval '${remember ? 30 : 1} days')`,
    [digest(token), row.id],
  );
  return token;
}
export async function localSignUp(name: string, email: string, password: string) {
  const db = await localDatabase();
  const id = randomUUID();
  const passwordHash = await hashPassword(password, 12);
  await db.transaction(async (tx) => {
    await tx.query(
      "insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)values($1,$2,now(),$3)",
      [id, email, JSON.stringify({ full_name: name })],
    );
    await tx.query("insert into local_auth.credentials values($1,$2,$3)", [
      id,
      email,
      passwordHash,
    ]);
  });
  return localSignIn(email, password, false);
}
export async function localSignOut(token: string | undefined) {
  if (token)
    await (
      await localDatabase()
    ).query("delete from local_auth.sessions where token_hash=$1", [digest(token)]);
}

async function localStoredPasskeyHash(): Promise<string | null> {
  const db = await localDatabase();
  try {
    const res = await db.query<{ passkey_hash: string }>(
      "select passkey_hash from public.admin_passkey where id=true limit 1",
    );
    return res.rows[0]?.passkey_hash ?? null;
  } catch (error) {
    if ((error as { code?: string })?.code === "42P01") return null;
    throw error;
  }
}

export async function localPasskeyStatus() {
  return { usingDatabasePasskey: Boolean(await localStoredPasskeyHash()) };
}

export async function localVerifyAdminPasskey(candidate: string): Promise<boolean> {
  if (!candidate) return false;
  const stored = await localStoredPasskeyHash();
  if (stored) {
    return verifyPassword(candidate, stored);
  }
  const fallback = process.env.ADMIN_SECRET_KEY || "indianxtrade-admin";
  return timingSafeEqual(
    createHash("sha256").update(candidate, "utf8").digest(),
    createHash("sha256").update(fallback, "utf8").digest(),
  );
}

export async function localPasskeySignIn(secretKey: string, remember = false) {
  await localRateLimit("admin-passkey");
  const valid = await localVerifyAdminPasskey(secretKey);
  if (!valid)
    throw Object.assign(new Error("Invalid Admin Passkey. Access denied."), { status: 401 });
  const db = await localDatabase();
  const admin = (
    await db.query<{ id: string }>(
      "select p.id from public.profiles p where p.role='admin' and not p.blocked order by p.created_at asc, p.id asc limit 1",
    )
  ).rows[0];
  if (!admin)
    throw Object.assign(new Error("An active administrator account is required."), { status: 403 });
  const token = randomBytes(32).toString("hex");
  await db.query(
    `insert into local_auth.sessions values($1,$2,now()+interval '${remember ? 30 : 1} days')`,
    [digest(token), admin.id],
  );
  return token;
}

export async function localUpdateAdminPasskey(currentPasskey: string, newPasskey: string) {
  const valid = await localVerifyAdminPasskey(currentPasskey);
  if (!valid)
    throw Object.assign(new Error("Current admin passkey is incorrect."), { status: 401 });
  const nextHash = await hashPassword(newPasskey, 12);
  const db = await localDatabase();
  await db.query(
    `insert into public.admin_passkey(id, passkey_hash, updated_at)
     values(true, $1, now())
     on conflict(id) do update set passkey_hash=excluded.passkey_hash, updated_at=excluded.updated_at`,
    [nextHash],
  );
}
