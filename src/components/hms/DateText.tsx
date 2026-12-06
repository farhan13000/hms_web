import { formatDate, formatDateTime } from '@/lib/format';

/** DD-MM-YYYY (or with a 12-hour time) in IST, inside a <time> element with the exact ISO value. */
export function DateText({
  value,
  withTime = false,
  empty = '—',
}: {
  value: string | Date | null | undefined;
  withTime?: boolean;
  empty?: string;
}) {
  if (value == null || value === '') return <span className="text-muted-foreground">{empty}</span>;
  const date = value instanceof Date ? value : new Date(value);
  return (
    <time dateTime={date.toISOString()} className="tabular-nums whitespace-nowrap">
      {withTime ? formatDateTime(date) : formatDate(date)}
    </time>
  );
}
