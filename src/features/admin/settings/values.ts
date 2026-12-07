import type { SettingItem } from '@/api/generated/model';

/** Same JSON value, ignoring the order of object keys. */
export const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, val: unknown) =>
    val && typeof val === 'object' && !Array.isArray(val)
      ? Object.fromEntries(
          Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : val,
  );
/** True while the setting has its default value (never saved, or saved back to the default). */
export const atDefault = (item: SettingItem): boolean =>
  item.isDefault || stable(item.value) === stable(item.default);
