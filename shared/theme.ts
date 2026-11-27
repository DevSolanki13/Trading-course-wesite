export type DiwaliThemeSettings = {
  enabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export const defaultDiwaliThemeSettings: DiwaliThemeSettings = {
  enabled: true,
  startsAt: null,
  endsAt: null,
};

/** Evaluates whether the Diwali theme is currently active based on toggle and optional schedule window. */
export function isDiwaliThemeActive(
  settings: Partial<DiwaliThemeSettings> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (settings?.enabled === false) return false;

  const nowMs = now.getTime();
  if (settings?.startsAt) {
    const startMs = Date.parse(settings.startsAt);
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (settings?.endsAt) {
    const endMs = Date.parse(settings.endsAt);
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }

  return true;
}
