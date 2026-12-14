import type { StatusTone } from '@/components/hms/StatusBadge';

export const saleTone: Record<string, StatusTone> = {
  COMPLETED: 'success',
  CANCELLED: 'danger',
};

/** Units of a sale line that can still come back. */
export const returnable = (line: { qty: number; returnedQty: number }): number => line.qty - line.returnedQty;
