import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, ExternalLink, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm, type FieldError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useGetBillingInvoice } from '@/api/generated/billing/billing';
import type { PharmacySale } from '@/api/generated/model';
import {
  getGetPharmacySaleQueryKey,
  useCancelPharmacySale,
  useGetPharmacySale,
  useReturnPharmacySale,
} from '@/api/generated/pharmacy/pharmacy';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { newKey } from '@/features/billing/utils';
import { todayIST } from '@/features/opd/utils';
import { invalidateStock } from '@/features/stock/cache';
import { expiryText, lineErrors } from '@/features/stock/utils';
import { applyApiError } from '@/lib/form-errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { PrintSaleBillButton } from './SaleBill';
import { returnable, saleTone } from './utils';

/** /pharmacy/sales/:id: one sale with its lines and returns; reprint, cancel (unpaid) or take a return (paid). */
export function SaleDetailPage() {
  const { id = '' } = useParams();
  const sale = useGetPharmacySale(id, { query: { retry: false } });
  if (sale.isLoading) return <Skeleton className="h-96 w-full" />;
  if (sale.isError || !sale.data)
    return <ErrorState error={sale.error} onRetry={() => void sale.refetch()} />;
  return <SaleDetail sale={sale.data} />;
}

function SaleDetail({ sale }: { sale: PharmacySale }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const invoice = useGetBillingInvoice(sale.invoiceId, { query: { staleTime: 10_000 } });
  const cancel = useCancelPharmacySale();
  const [cancelling, setCancelling] = useState(false);
  const [returning, setReturning] = useState(false);
  const totals = invoice.data?.totals;
  const open = sale.status === 'COMPLETED';
  const canCancel = open && totals?.paid === 0;
  const canReturn =
    open &&
    totals?.due === 0 &&
    todayIST() <= sale.returnableUntil &&
    sale.lines.some((l) => returnable(l) > 0);
  const refresh = async (next: PharmacySale) => {
    queryClient.setQueryData(getGetPharmacySaleQueryKey(sale.id), next);
    await invalidateStock(queryClient);
    await invoice.refetch();
  };
  const buyer = sale.patient ? `${sale.patient.fullName} · ${sale.patient.uhid}` : sale.customer?.name;

  return (
    <div className="space-y-4">
      <PageHeader
        title={sale.invoiceNo}
        description={`${buyer ?? ''} · ${formatDateTime(sale.createdAt)}`}
        actions={
          <>
            <PrintSaleBillButton sale={sale} paper="80mm" />
            <PrintSaleBillButton sale={sale} paper="a5" />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <StatusBadge tone={saleTone[sale.status] ?? 'neutral'}>
          {t(`pharmacy.sales.status.${sale.status}`)}
        </StatusBadge>
        {sale.cancelReason && (
          <span>{t('pharmacy.detail.cancelledBecause', { reason: sale.cancelReason })}</span>
        )}
        {sale.prescriber && (
          <span>
            {t('pharmacy.bill.prescriber')}: {sale.prescriber.name}
            {sale.prescriber.regNo ? ` (${sale.prescriber.regNo})` : ''}
            {sale.prescriber.rxRef ? ` · Rx ${sale.prescriber.rxRef}` : ''}
          </span>
        )}
        <Link
          className="inline-flex items-center gap-1 text-billing underline-offset-4 hover:underline"
          to={`/billing/bills/${sale.invoiceId}`}
        >
          <ExternalLink className="size-4" aria-hidden />
          {t('pharmacy.detail.bill')}
        </Link>
      </div>

      <Table aria-label={t('pharmacy.counter.cart')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('pharmacy.bill.item')}</TableHead>
            <TableHead>{t('stock.grn.cols.batchNo')}</TableHead>
            <TableHead>{t('stock.grn.cols.expiry')}</TableHead>
            <TableHead className="text-right">{t('pharmacy.bill.qty')}</TableHead>
            <TableHead className="text-right">{t('pharmacy.detail.returned')}</TableHead>
            <TableHead className="text-right">{t('pharmacy.bill.rate')}</TableHead>
            <TableHead className="text-right">{t('pharmacy.bill.amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sale.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>
                <span className="font-medium">{l.itemName}</span>
                {l.dosage && <span className="block text-sm text-muted-foreground">{l.dosage}</span>}
              </TableCell>
              <TableCell className="font-mono">{l.batchNo}</TableCell>
              <TableCell>{expiryText(l.expiry)}</TableCell>
              <TableCell className="text-right">{l.qty}</TableCell>
              <TableCell className="text-right">{l.returnedQty || ''}</TableCell>
              <TableCell className="text-right">
                <Money paise={l.rate} />
              </TableCell>
              <TableCell className="text-right">
                <Money paise={l.amount} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-2">
          {sale.returns.length > 0 && (
            <>
              <h2 className="font-semibold">{t('pharmacy.detail.returns')}</h2>
              <ul className="space-y-1 text-sm">
                {sale.returns.map((r) => (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-2">
                    <span>
                      <span className="font-mono">{r.creditNoteNo}</span> · {formatDateTime(r.createdAt)} ·{' '}
                      {r.reason}
                    </span>
                    <Money paise={r.amount} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {open && (
            <p className="text-sm text-muted-foreground">
              {t('pharmacy.detail.returnUntil', {
                date: formatDate(`${sale.returnableUntil}T00:00:00+05:30`),
              })}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {canReturn && (
              <Can permission="pharmacy.return">
                <Button className="min-h-11" onClick={() => setReturning(true)}>
                  <Undo2 aria-hidden />
                  {t('pharmacy.detail.takeReturn')}
                </Button>
              </Can>
            )}
            {canCancel && (
              <Can permission="pharmacy.sell">
                <Button variant="outline" className="min-h-11" onClick={() => setCancelling(true)}>
                  <Ban aria-hidden />
                  {t('pharmacy.detail.cancel')}
                </Button>
              </Can>
            )}
          </div>
        </div>
        {totals && (
          <dl className="space-y-1 rounded-md border p-4">
            <Row label={t('pharmacy.bill.net')} paise={totals.net} strong />
            <Row label={t('pharmacy.bill.paid')} paise={totals.paid} />
            {totals.credited > 0 && <Row label={t('pharmacy.detail.credited')} paise={totals.credited} />}
            {totals.refunded > 0 && <Row label={t('pharmacy.detail.refunded')} paise={totals.refunded} />}
            {totals.due > 0 && <Row label={t('pharmacy.bill.due')} paise={totals.due} />}
          </dl>
        )}
      </div>

      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('pharmacy.detail.cancelTitle', { no: sale.invoiceNo })}
        description={t('pharmacy.detail.cancelText')}
        confirmLabel={t('pharmacy.detail.cancel')}
        pending={cancel.isPending}
        onConfirm={(reason) => {
          cancel
            .mutateAsync({ id: sale.id, data: { reason } })
            .then(async (next) => {
              toast.success(t('pharmacy.detail.cancelled'));
              setCancelling(false);
              await refresh(next);
            })
            .catch((error: unknown) => {
              setCancelling(false);
              toast.error(
                problemOf(error)?.code === 'SALE_PAID'
                  ? t('pharmacy.detail.paidNoCancel')
                  : (applyApiError({ setError: () => undefined }, error) ?? t('errors.generic')),
              );
            });
        }}
      />
      {returning && <ReturnDialog sale={sale} onClose={() => setReturning(false)} onDone={refresh} />}
    </div>
  );
}

function Row({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) {
  return (
    <div
      className={strong ? 'flex justify-between gap-3 text-lg font-semibold' : 'flex justify-between gap-3'}
    >
      <dt>{label}</dt>
      <dd>
        <Money paise={paise} />
      </dd>
    </div>
  );
}

type ReturnValues = { reason: string; lines: { saleLineId: string; qty: string; restock: boolean }[] };

/**
 * Take medicines back (spec W6): units per line (never more than sold minus already returned), whether each goes
 * back on the shelf, and why. The API credits the bill and raises refunds, which are approved and paid in billing.
 */
function ReturnDialog({
  sale,
  onClose,
  onDone,
}: {
  sale: PharmacySale;
  onClose: () => void;
  onDone: (next: PharmacySale) => Promise<void>;
}) {
  const { t } = useTranslation();
  const giveBack = useReturnPharmacySale();
  const [key] = useState(newKey);
  const [formError, setFormError] = useState<string | null>(null);
  const lines = sale.lines.filter((l) => returnable(l) > 0);
  const schema = z
    .object({
      reason: z.string().trim().min(3, 'stock.batch.errors.reason').max(500, 'masters.errors.tooLong'),
      lines: z.array(z.object({ saleLineId: z.string(), qty: z.string().trim(), restock: z.boolean() })),
    })
    .superRefine((v, ctx) => {
      v.lines.forEach((l, i) => {
        const max = returnable(lines[i]!);
        if (l.qty && !(/^\d{1,5}$/.test(l.qty) && +l.qty <= max)) {
          ctx.addIssue({ code: 'custom', path: ['lines', i, 'qty'], message: 'pharmacy.errors.returnQty' });
        }
      });
      if (!v.lines.some((l) => +l.qty > 0)) {
        ctx.addIssue({ code: 'custom', path: ['reason'], message: 'pharmacy.errors.nothingToReturn' });
      }
    });
  const form = useForm<ReturnValues>({
    resolver: zodResolver(schema),
    defaultValues: { reason: '', lines: lines.map((l) => ({ saleLineId: l.id, qty: '', restock: true })) },
  });
  const rows = useFieldArray({ control: form.control, name: 'lines' });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    const chosen = v.lines
      .filter((l) => +l.qty > 0)
      .map((l) => ({ saleLineId: l.saleLineId, qty: Number(l.qty), restock: l.restock }));
    try {
      const res = await giveBack.mutateAsync({
        id: sale.id,
        headers: { 'Idempotency-Key': key },
        data: { reason: v.reason.trim(), lines: chosen },
      });
      toast.success(t('pharmacy.detail.returnSaved', { no: res.creditNoteNo }), {
        description: res.refundIds.length ? t('pharmacy.detail.refundNext') : undefined,
      });
      await onDone(res.sale);
      onClose();
    } catch (error) {
      const byLine = lineErrors(problemOf(error));
      for (const [k, fields] of Object.entries(byLine)) {
        // errors[] index the lines that were sent; map them back to the rows shown
        const sentIds = v.lines.filter((l) => +l.qty > 0).map((l) => l.saleLineId);
        const row = v.lines.findIndex((l) => l.saleLineId === sentIds[Number(k)]);
        if (row >= 0 && fields.qty) form.setError(`lines.${row}.qty`, { message: fields.qty });
      }
      setFormError(
        problemOf(error)?.code === 'RETURN_NOT_ALLOWED'
          ? t('pharmacy.detail.windowOver')
          : (applyApiError(form, error, { fields: { reason: true } }) ?? null),
      );
    }
  });

  return (
    <Dialog open onOpenChange={(o) => !o && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('pharmacy.detail.returnTitle', { no: sale.invoiceNo })}</DialogTitle>
            <DialogDescription>{t('pharmacy.detail.returnText')}</DialogDescription>
          </DialogHeader>
          {formError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {formError}
            </p>
          )}
          <ul className="divide-y rounded-md border">
            {rows.fields.map((f, i) => {
              const l = lines[i]!;
              const err = (errors.lines?.[i] as { qty?: FieldError } | undefined)?.qty;
              return (
                <li key={f.id} className="flex flex-wrap items-end gap-3 p-3">
                  <div className="min-w-48 flex-1">
                    <p className="font-medium">{l.itemName}</p>
                    <p className="text-sm text-muted-foreground">
                      {l.batchNo} · {t('pharmacy.detail.canReturn', { count: returnable(l) })}
                    </p>
                  </div>
                  <FormField id={`return-qty-${i}`} label={t('pharmacy.detail.returnQty')} error={err}>
                    <Input
                      id={`return-qty-${i}`}
                      inputMode="numeric"
                      autoFocus={i === 0}
                      className="h-11 w-24 text-right"
                      aria-invalid={!!err}
                      {...form.register(`lines.${i}.qty`)}
                    />
                  </FormField>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" {...form.register(`lines.${i}.restock`)} />
                    {t('pharmacy.detail.restock')}
                  </label>
                </li>
              );
            })}
          </ul>
          <FormField id="return-reason" label={t('reason.label')} error={errors.reason}>
            <Textarea id="return-reason" aria-invalid={!!errors.reason} {...form.register('reason')} />
          </FormField>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={isSubmitting}
              onClick={onClose}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={isSubmitting}>
              {isSubmitting ? t('common.saving') : t('pharmacy.detail.saveReturn')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
