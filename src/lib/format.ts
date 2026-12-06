// Display helpers. Money arrives as integer paise and is formatted with integer maths only (no floats).
// Dates and times are shown in IST (Asia/Kolkata) whatever the computer's own time zone is.

const TZ = 'Asia/Kolkata';

/** 12345650 → "₹1,23,456.50" (Indian grouping); negative → "-₹500.00". Accepts number or bigint paise. */
export function formatPaise(paise: number | bigint): string {
  if (typeof paise === 'number' && !Number.isInteger(paise))
    throw new Error(`paise must be an integer: ${paise}`);
  let value = BigInt(paise);
  const negative = value < 0n;
  if (negative) value = -value;
  const rupees = (value / 100n).toString();
  const fraction = (value % 100n).toString().padStart(2, '0');
  const last3 = rupees.slice(-3);
  const rest = rupees.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${negative ? '-' : ''}₹${grouped}.${fraction}`;
}

const toDate = (value: Date | string | number) => (value instanceof Date ? value : new Date(value));

const dateParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const timeParts = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const part = (parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) =>
  parts.find((p) => p.type === type)?.value ?? '';

/** "06-12-2026" (DD-MM-YYYY, IST). */
export function formatDate(value: Date | string | number): string {
  const p = dateParts.formatToParts(toDate(value));
  return `${part(p, 'day')}-${part(p, 'month')}-${part(p, 'year')}`;
}

/** "03:45 PM" (12-hour, IST). */
export function formatTime(value: Date | string | number): string {
  const p = timeParts.formatToParts(toDate(value));
  return `${part(p, 'hour')}:${part(p, 'minute')} ${part(p, 'dayPeriod').toUpperCase()}`;
}

/** "06-12-2026 03:45 PM" (IST). */
export const formatDateTime = (value: Date | string | number): string =>
  `${formatDate(value)} ${formatTime(value)}`;
