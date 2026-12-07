/**
 * How an OPD token could look with this prefix and padding, e.g. ("T", 3) → "T007". The real token counter comes
 * with the OPD step (A06); this is only a sample for the settings screen.
 */
export const tokenSample = (prefix: string, padding: number, value = 7): string =>
  `${prefix}${String(value).padStart(padding, '0')}`;
