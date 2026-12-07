// Money typed by people is in rupees; the API wants integer paise. Conversion works on the digits as text,
// so "0.29" is 29 paise exactly (no floating point).

// At most 13 rupee digits: ₹99,99,99,99,99,999.99 stays far inside Number.MAX_SAFE_INTEGER paise.
/** "1,250.50" / "₹ 1250.5" / "500" → paise (125050 / 125050 / 50000); null when it is not an amount. */
export function parseRupees(text: string): number | null {
  const s = text.trim().replace(/^₹\s*/, '').replace(/,/g, '');
  const m = /^(\d{1,13})(?:\.(\d{0,2}))?$/.exec(s); // up to 13 rupee digits, 2 paise digits
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** Paise → text for an editable input: 125050 → "1250.50", 50000 → "500". */
export function paiseToInput(paise: number): string {
  const rupees = Math.trunc(paise / 100);
  const rest = paise % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, '0')}`;
}

/** "12.5" → 1250 basis points (percent with up to 2 decimals); null when not a percentage 0-100. */
export function parsePercentToBp(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{0,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bp <= 10000 ? bp : null;
}

/** 1250 → "12.5", 1000 → "10". */
export const bpToPercentText = (bp: number): string => {
  const whole = Math.trunc(bp / 100);
  const rest = bp % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}`;
};
