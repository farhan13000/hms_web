import { useQueryClient } from '@tanstack/react-query';
import { Ban, ReceiptIndianRupee, Undo2, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  getGetBillingInvoiceAuditQueryKey,
  useCancelBillingInvoice,
  useGetBillingInvoice,
} from '@/api/generated/billing/billing';
import type { BillingPayment } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { AuditTrail } from './AuditTrail';
import { BillTotals } from './BillTotals';
import { PrintBillButton, PrintReceiptButton } from './PrintButtons';
import { RefundActions, RequestRefundDialog } from './RefundDialogs';
import { useUserNames } from './useUserNames';
import { bpText, invoiceTone, refundTone } from './utils';

const CANCEL_ERRORS: Record<string, string> = {
  UNREFUNDED_PAYMENTS: 'billing.cancel.unrefunded',
  REFUND_IN_PROGRESS: 'billing.cancel.refundInProgress',
  DISCOUNT_PENDING: 'billing.draft.discountPending',
};

/** /billing/bills/:id: one bill with its lines, payments, refunds, credit note and who did what. */
export function BillDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const invoice = useGetBillingInvoice(id, { query: { retry: false } });
  const cancel = useCancelBillingInvoice();
  const canRefund = usePermission('billing.refund');
  const canCollect = usePermission('billing.collect');
  const [cancelling, setCancelling] = useState(false);
  const [refundFor, setRefundFor] = useState<BillingPayment | null>(null);
  const inv = invoice.data;
  const name = useUserNames([
    ...(inv?.payments.map((p) => p.receivedById) ?? []),
    ...(inv?.refunds.flatMap((r) => [r.requestedById, r.decidedById, r.paidById]) ?? []),
    inv?.discount?.byId,
    inv?.discount?.approvedById,
  ]);

  if (invoice.isLoading) return <Skeleton className="h-96 w-full" />;
  if (problemOf(invoice.error)?.code === 'INVOICE_NOT_FOUND') {
    return <EmptyState icon={ReceiptIndianRupee} title={t('billing.detail.notFound')} />;
  }
  if (invoice.isError || !inv)
    return <ErrorState error={invoice.error} onRetry={() => void invoice.refetch()} />;

  const reload = () => {
    void invoice.refetch();
    void queryClient.invalidateQueries({ queryKey: getGetBillingInvoiceAuditQueryKey(id) });
  };
  const doCancel = async (reason: string) => {
    try {
      await cancel.mutateAsync({ id, data: { reason } });
      toast.success(t('billing.cancel.done'));
      setCancelling(false);
      reload();
    } catch (error) {
      const key = CANCEL_ERRORS[problemOf(error)?.code ?? ''];
      toast.error(key ? t(key) : applyApiError({ setError: () => undefined }, error));
    }
  };
  const atCounter = inv.status === 'DRAFT' || (inv.status === 'FINAL' && inv.totals.due > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
            <span className="font-mono">{inv.invoiceNo ?? t('billing.status.DRAFT')}</span>
            <StatusBadge tone={invoiceTone[inv.status] ?? 'neutral'}>
              {t(`billing.status.${inv.status}`)}
            </StatusBadge>
          </h1>
          <p className="text-muted-foreground">
            {inv.patient && (
              <Link
                to={`/patients/${inv.patient.id}`}
                className="text-foreground underline-offset-4 hover:underline"
              >
                {inv.patient.fullName} · <span className="font-mono">{inv.patient.uhid}</span>
              </Link>
            )}{' '}
            · {formatDateTime(inv.finalizedAt ?? inv.createdAt)}
            {inv.payerType && ` · ${inv.payerType.name}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {atCounter && (
            <Can permission="billing.create">
              <Button asChild className="min-h-11">
                <Link to={`/billing?invoiceId=${inv.id}`}>
                  <Wallet aria-hidden />
                  {inv.status === 'DRAFT' ? t('billing.detail.edit') : t('billing.detail.collect')}
                </Link>
              </Button>
            </Can>
          )}
          {inv.status !== 'DRAFT' && <PrintBillButton invoice={inv} />}
          {inv.status !== 'CANCELLED' && (
            <Can permission="billing.cancel">
              <Button variant="outline" className="min-h-11" onClick={() => setCancelling(true)}>
                <Ban aria-hidden />
                {t('billing.cancel.action')}
              </Button>
            </Can>
          )}
        </div>
      </div>

      {inv.status === 'CANCELLED' && (
        <p role="status" className="rounded-md bg-red-50 p-3 text-sm text-red-900">
          {t('billing.detail.cancelled', { at: inv.cancelledAt ? formatDateTime(inv.cancelledAt) : '' })}
          {inv.cancelReason && ` “${inv.cancelReason}”`}
          {inv.creditNote && (
            <>
              {' '}
              · {t('billing.detail.creditNote')}{' '}
              <span className="font-mono">{inv.creditNote.creditNoteNo}</span> (
              <Money paise={inv.creditNote.amount} />)
            </>
          )}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>{t('billing.detail.lines')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('billing.line.description')}</TableHead>
                  <TableHead className="text-right">{t('billing.line.qty')}</TableHead>
                  <TableHead className="text-right">{t('billing.line.rate')}</TableHead>
                  <TableHead className="text-right">{t('billing.line.discount')}</TableHead>
                  <TableHead className="text-right">{t('billing.line.gst')}</TableHead>
                  <TableHead className="text-right">{t('billing.line.amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.lines.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      {l.description}
                      {l.hsnSac && (
                        <span className="block text-xs text-muted-foreground">HSN/SAC {l.hsnSac}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">{l.qty}</TableCell>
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <div className="space-y-3">
          <BillTotals totals={inv.totals} />
          {inv.discount && (
            <p className="text-sm text-muted-foreground">
              {t('billing.detail.discountBy', {
                reason: t(`billing.discount.reasons.${inv.discount.reason}`),
                by: name(inv.discount.byId),
              })}
              {inv.discount.approvedById &&
                ` · ${t('billing.detail.approvedBy', { name: name(inv.discount.approvedById) })}`}
            </p>
          )}
          {inv.pendingDiscount && (
            <p className="text-sm text-amber-900">
              {t('billing.draft.waiting', { pct: bpText(inv.pendingDiscount.basisPoints) })}
            </p>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('billing.detail.payments')}</CardTitle>
        </CardHeader>
        <CardContent>
          {inv.payments.length === 0 ? (
            <p className="text-muted-foreground">{t('billing.detail.noPayments')}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('billing.detail.receipt')}</TableHead>
                  <TableHead>{t('billing.pay.mode')}</TableHead>
                  <TableHead>{t('billing.detail.receivedBy')}</TableHead>
                  <TableHead className="text-right">{t('billing.pay.amount')}</TableHead>
                  <TableHead className="text-right">{t('billing.refund.refundable')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('common.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <span className="font-mono">{p.receiptNo}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(p.receivedAt)}
                      </span>
                    </TableCell>
                    <TableCell>
                      {t(`billing.mode.${p.mode}`)}
                      {p.reference && (
                        <span className="block text-xs text-muted-foreground">{p.reference}</span>
                      )}
                    </TableCell>
                    <TableCell>{name(p.receivedById)}</TableCell>
                    <TableCell className="text-right">
                      <Money paise={p.amount} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Money paise={p.refundable} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-2">
                        <PrintReceiptButton payment={p} size="sm" />
                        {canRefund && inv.status === 'FINAL' && p.refundable > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-10"
                            onClick={() => setRefundFor(p)}
                          >
                            <Undo2 aria-hidden />
                            {t('billing.refund.action')}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {inv.refunds.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t('billing.detail.refunds')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('billing.refund.number')}</TableHead>
                  <TableHead>{t('billing.list.status')}</TableHead>
                  <TableHead>{t('reason.label')}</TableHead>
                  <TableHead>{t('billing.refund.people')}</TableHead>
                  <TableHead className="text-right">{t('billing.pay.amount')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('common.actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inv.refunds.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono">{r.refundNo ?? '–'}</TableCell>
                    <TableCell>
                      <StatusBadge tone={refundTone[r.status] ?? 'neutral'}>
                        {t(`billing.refundStatus.${r.status}`)}
                      </StatusBadge>
                    </TableCell>
                    <TableCell>
                      {r.reason}
                      {r.decisionNote && (
                        <span className="block text-xs text-muted-foreground">“{r.decisionNote}”</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {t('billing.refund.askedBy', { name: name(r.requestedById) })}
                      {r.decidedById && (
                        <span className="block">
                          {t('billing.refund.decidedBy', { name: name(r.decidedById) })}
                        </span>
                      )}
                      {r.paidById && (
                        <span className="block">
                          {t('billing.refund.paidBy', { name: name(r.paidById) })}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Money paise={r.amount} />
                    </TableCell>
                    <TableCell>
                      <RefundActions refund={r} canDecide={canRefund} canPay={canCollect} onDone={reload} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t('billing.audit.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <AuditTrail invoiceId={inv.id} />
        </CardContent>
      </Card>

      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('billing.cancel.title')}
        description={inv.status === 'FINAL' ? t('billing.cancel.finalNote') : undefined}
        confirmLabel={t('billing.cancel.action')}
        pending={cancel.isPending}
        onConfirm={(reason) => void doCancel(reason)}
      />
      {refundFor && (
        <RequestRefundDialog
          key={refundFor.id}
          payment={refundFor}
          open
          onOpenChange={(open) => !open && setRefundFor(null)}
          onDone={reload}
        />
      )}
    </div>
  );
}
