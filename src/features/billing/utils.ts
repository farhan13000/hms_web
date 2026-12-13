import type { StatusTone } from '@/components/hms/StatusBadge';

export const PAYMENT_MODES = ['CASH', 'UPI', 'CARD', 'CHEQUE'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const DISCOUNT_REASONS = ['HARDSHIP', 'STAFF', 'SCHEME', 'COMPLAINT', 'VIP', 'OTHER'] as const;
export type DiscountReason = (typeof DISCOUNT_REASONS)[number];

export const invoiceTone: Record<string, StatusTone> = {
  DRAFT: 'warning',
  FINAL: 'success',
  CANCELLED: 'danger',
};
export const refundTone: Record<string, StatusTone> = {
  REQUESTED: 'warning',
  APPROVED: 'info',
  PAID: 'success',
  REJECTED: 'neutral',
};
export const shiftTone: Record<string, StatusTone> = {
  OPEN: 'info',
  PENDING_APPROVAL: 'warning',
  CLOSED: 'success',
};

/** Indian notes and coins for the cash count, in paise (₹500 … ₹1). */
export const DENOMINATIONS = [50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100] as const;

/** The form key of a note: "n50000" (a plain number would look like an array index to the form library). */
export const noteKey = (paise: number): string => `n${paise}`;

/** Cash counted from "how many of each" (keyed by noteKey): integer paise, never floats. Empty or bad counts are 0. */
export function denominationTotal(counts: Readonly<Record<string, string | undefined>>): number {
  return DENOMINATIONS.reduce((sum, d) => {
    const text = counts[noteKey(d)]?.trim() ?? '';
    const n = /^\d{1,6}$/.test(text) ? Number(text) : 0;
    return sum + n * d;
  }, 0);
}

/** A new Idempotency-Key. Made once per payment / bill / refund attempt and kept for retries of that attempt. */
export const newKey = (): string => crypto.randomUUID();

/** "1500" basis points → "15 %" */
export const bpText = (bp: number): string => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)} %`;

/**
 * Prints a PDF from the API (bill or receipt): loads it into a hidden frame and opens the browser's print dialog,
 * so the counter does not need a new tab. The paper size is in the PDF itself (receipt size is a setting).
 */
export function printPdf(pdf: Blob, title: string): void {
  const url = URL.createObjectURL(pdf);
  const frame = document.createElement('iframe');
  frame.title = title;
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.src = url;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    // give the print dialog time to read the frame before it goes
    setTimeout(() => {
      URL.revokeObjectURL(url);
      frame.remove();
    }, 60_000);
  };
  document.body.appendChild(frame);
}
