import { Clock, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useAddBillingInvoiceLine,
  useFinalizeBillingInvoice,
  useRemoveBillingInvoiceLine,
  useUpdateBillingInvoiceLine,
} from '@/api/generated/billing/billing';
import type { BillingInvoice, BillingInvoiceLinesItem } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { Money } from '@/components/hms/Money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { applyApiError } from '@/lib/form-errors';
import { BillTotals } from './BillTotals';
import { DiscountCard } from './DiscountCard';
import { ServicePicker } from './ServicePicker';
import { bpText } from './utils';

const errorMessage = (t: (k: string) => string, error: unknown) => {
  const code = problemOf(error)?.code;
  if (code === 'DISCOUNT_PENDING') return t('billing.draft.discountPending');
  if (code === 'EMPTY_BILL') return t('billing.draft.empty');
  return applyApiError({ setError: () => undefined }, error);
};

/**
 * A draft bill at the counter: lines (qty of rate-list lines can change; charge lines come from their module),
 * add a service, discounts, live totals from the API, finalize. Any line change removes the discount (the API
 * does this, because a discount was given for the old total).
 */
export function DraftBill({
  invoice,
  onChange,
}: {
  invoice: BillingInvoice;
  /** the bill after a change (or nothing: reload it) */
  onChange: (next?: BillingInvoice) => void;
}) {
  const { t } = useTranslation();
  const add = useAddBillingInvoiceLine();
  const remove = useRemoveBillingInvoiceLine();
  const update = useUpdateBillingInvoiceLine();
  const finalize = useFinalizeBillingInvoice();
  const [error, setError] = useState<string | null>(null);
  const pending = invoice.pendingDiscount;
  const busy = add.isPending || remove.isPending || update.isPending || finalize.isPending;

  const run = async (action: () => Promise<BillingInvoice>) => {
    setError(null);
    try {
      onChange(await action());
    } catch (e) {
      setError(errorMessage(t, e));
    }
  };

  const changeQty = (line: BillingInvoiceLinesItem, text: string) => {
    const qty = Number(text);
    if (!Number.isInteger(qty) || qty < 1 || qty > 9999 || qty === line.qty) return;
    void run(() => update.mutateAsync({ id: invoice.id, lineId: line.id, data: { qty } }));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-3">
        {pending && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            <Clock className="size-4" aria-hidden />
            {t('billing.draft.waiting', { pct: bpText(pending.basisPoints) })}
          </p>
        )}
        <Table aria-label={t('billing.draft.lines')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('billing.line.description')}</TableHead>
              <TableHead className="w-24">{t('billing.line.qty')}</TableHead>
              <TableHead className="text-right">{t('billing.line.rate')}</TableHead>
              <TableHead className="text-right">{t('billing.line.discount')}</TableHead>
              <TableHead className="text-right">{t('billing.line.gst')}</TableHead>
              <TableHead className="text-right">{t('billing.line.amount')}</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">{t('common.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoice.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  {l.description}
                  {l.chargeId && (
                    <span className="block text-xs text-muted-foreground">{t('billing.line.fromOrder')}</span>
                  )}
                </TableCell>
                <TableCell>
                  {l.chargeId ? (
                    l.qty
                  ) : (
                    <Input
                      key={`${l.id}-${l.qty}`}
                      type="number"
                      min={1}
                      max={9999}
                      defaultValue={l.qty}
                      disabled={busy || !!pending}
                      aria-label={t('billing.line.qtyOf', { name: l.description })}
                      className="h-10 w-20"
                      onBlur={(e) => changeQty(l, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          changeQty(l, e.currentTarget.value);
                        }
                      }}
                    />
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={l.rate} />
                </TableCell>
                <TableCell className="text-right">
                  {l.discount > 0 ? <Money paise={-l.discount} /> : '–'}
                </TableCell>
                <TableCell className="text-right">{l.gst > 0 ? <Money paise={l.gst} /> : '–'}</TableCell>
                <TableCell className="text-right">
                  <Money paise={l.amount} />
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-10"
                    disabled={busy || !!pending}
                    aria-label={t('billing.line.remove', { name: l.description })}
                    onClick={() => void run(() => remove.mutateAsync({ id: invoice.id, lineId: l.id }))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ServicePicker
          disabled={busy || !!pending}
          onPick={(s) =>
            void run(() => add.mutateAsync({ id: invoice.id, data: { serviceId: s.id, qty: 1 } }))
          }
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="space-y-4">
        <BillTotals totals={invoice.totals} />
        <Button
          type="button"
          className="min-h-12 w-full text-base"
          disabled={busy || !!pending || invoice.lines.length === 0}
          onClick={() => void run(() => finalize.mutateAsync({ id: invoice.id }))}
        >
          {finalize.isPending ? t('common.saving') : t('billing.draft.finalize')}
        </Button>
        {!pending && invoice.lines.length > 0 && (
          <Can permission="billing.create">
            <details className="rounded-md border p-3">
              <summary className="min-h-8 cursor-pointer font-medium">{t('billing.discount.open')}</summary>
              <div className="pt-3">
                <DiscountCard
                  key={invoice.lines.map((l) => `${l.id}:${l.discount}`).join()}
                  invoice={invoice}
                  onSaved={() => onChange()}
                />
              </div>
            </details>
          </Can>
        )}
      </div>
    </div>
  );
}
