import { formatPaise } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Integer paise → "₹1,23,456.50". Tabular digits so columns of amounts line up. */
export function Money({ paise, className }: { paise: number | bigint; className?: string }) {
  return <span className={cn('tabular-nums whitespace-nowrap', className)}>{formatPaise(paise)}</span>;
}
