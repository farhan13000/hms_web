/** Form schemas and option lists of the insurance screens (kept apart from the components for fast refresh). */
import { z } from 'zod';
import type { InsurancePreauthActionAction } from '@/api/generated/model';
import { parseRupees } from '@/lib/rupees';

/** Payer types and claim channels, as the API accepts them. */
export const PAYER_TYPES = ['INSURER', 'TPA', 'PMJAY', 'CGHS', 'ECHS', 'STATE_SCHEME'] as const;
export const CHANNELS = ['NHCX', 'TMS', 'PORTAL', 'EMAIL'] as const;

export const NOTE_REQUIRED: readonly InsurancePreauthActionAction[] = ['query', 'reject', 'cancel'];
export const AMOUNT_REQUIRED: readonly InsurancePreauthActionAction[] = ['approve'];
export const AMOUNT_ASKED: readonly InsurancePreauthActionAction[] = ['enhance', 'final'];

/** The form of a pre-auth step: amount (approve: required), payer reference, note (query / reject / cancel: required). */
export const preauthStepSchema = (action: InsurancePreauthActionAction) =>
  z.object({
    amount: AMOUNT_REQUIRED.includes(action)
      ? z.string().refine((v) => (parseRupees(v) ?? 0) > 0, 'billing.pay.errors.amount')
      : z.string().refine((v) => v.trim() === '' || (parseRupees(v) ?? 0) > 0, 'billing.pay.errors.amount'),
    payerRef: z.string().trim().max(60),
    note: NOTE_REQUIRED.includes(action)
      ? z.string().trim().min(3, 'ipBilling.errors.reasonMin').max(500)
      : z.string().trim().max(500),
  });
const amount = z.string().refine((v) => (parseRupees(v) ?? 0) > 0, 'billing.pay.errors.amount');
export const SettlementSchema = z
  .object({
    utr: z.string().trim().min(4, 'insurance.settle.errors.utr').max(40),
    paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'insurance.settle.errors.date'),
    gross: amount,
    tds: z.string().refine((v) => v.trim() === '' || parseRupees(v) !== null, 'billing.pay.errors.amount'),
    deductions: z.array(
      z.object({ reason: z.string().trim().min(2, 'insurance.settle.errors.reason'), amount }),
    ),
    final: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const gross = parseRupees(v.gross) ?? 0;
    const tds = parseRupees(v.tds || '0') ?? 0;
    if (tds > gross) ctx.addIssue({ code: 'custom', path: ['tds'], message: 'insurance.settle.errors.tds' });
  });
export type SettlementValues = z.infer<typeof SettlementSchema>;

/** Net = gross - TDS, in paise (what should reach the bank); null while the amounts are not valid. */
export function netOf(v: Pick<SettlementValues, 'gross' | 'tds'>): number | null {
  const gross = parseRupees(v.gross);
  const tds = parseRupees(v.tds || '0');
  return gross === null || tds === null || tds > gross ? null : gross - tds;
}
