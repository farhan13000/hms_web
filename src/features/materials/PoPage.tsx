import { zodResolver } from '@hookform/resolvers/zod';
import { Check, PackagePlus, ReceiptText, Send } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import {
  acknowledgePurchaseOrder,
  amendPurchaseOrder,
  approvePurchaseOrder,
  cancelPurchaseOrder,
  purchaseOrderPdf,
  sendPurchaseOrder,
  shortClosePurchaseOrder,
  useGetPurchaseOrder,
  useListVendorInvoices,
} from '@/api/generated/materials/materials';
import type { PurchaseOrder } from '@/api/generated/model';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PrintPdfButton } from '@/features/billing/PrintButtons';
import { FormField } from '@/features/admin/masters/fields';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { MaterialsTabs, Status } from './shared';
import { useMatAction } from './useMatAction';
import { myApprovalLevel } from './utils';

const RECEIVING = ['APPROVED', 'SENT', 'ACKNOWLEDGED', 'PARTIAL'];

/** /procurement/pos/:id: one PO with its lines, receipts, invoices and versions, and what can be done next. */
export function PoPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const has = usePermissions();
  const me = useAuthStore((s) => s.user);
  const q = useGetPurchaseOrder(id);
  const invoices = useListVendorInvoices({ poId: id, pageSize: 50 });
  const { busy, run } = useMatAction();
  const [dialog, setDialog] = useState<'cancel' | 'short' | 'amend' | null>(null);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const po = q.data;
  const level = myApprovalLevel(has);
  const mine = po.createdBy?.id === me?.id;
  return (
    <div>
      <PageHeader
        title={t('materials.po.titleOne', { no: po.poNo })}
        description={`${po.vendor.name} · ${po.store.name}${po.version > 1 ? ` · v${po.version}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Status value={po.status} />
            <PrintPdfButton load={() => purchaseOrderPdf(po.id)} title={po.poNo} label={t('materials.po.print')} />
          </div>
        }
      />
      <MaterialsTabs />
      <dl className="mb-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{t('materials.po.total')}</dt>
          <dd className="font-semibold">
            <Money paise={po.total} /> <span className="font-normal text-muted-foreground">({t('materials.po.gstIncl')})</span>
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.pr.level')}</dt>
          <dd>{t('materials.pr.levelText', { level: po.required.level, label: po.required.label })}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.po.deliverBy')}</dt>
          <dd>{po.deliveryBy ? <DateText value={po.deliveryBy} /> : '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.po.approvedBy')}</dt>
          <dd>
            {po.approvedBy ? (
              <>
                {po.approvedBy.name} · <DateText value={po.approvedAt} withTime />
              </>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>
      {po.cancelReason && <p className="mb-4 rounded-md bg-muted p-3 text-sm">{po.cancelReason}</p>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>{t('materials.common.item')}</TableHead>
            <TableHead className="text-right">{t('materials.common.qty')}</TableHead>
            <TableHead className="text-right">{t('materials.po.rate')}</TableHead>
            <TableHead className="text-right">{t('materials.po.amount')}</TableHead>
            <TableHead className="text-right">{t('materials.po.received')}</TableHead>
            <TableHead className="text-right">{t('materials.po.invoiced')}</TableHead>
            <TableHead className="text-right">{t('materials.po.balance')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {po.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.lineNo}</TableCell>
              <TableCell>
                {l.item.name} <span className="font-mono text-xs text-muted-foreground">{l.item.code}</span>
              </TableCell>
              <TableCell className="text-right">
                {l.qty} {l.item.unit}
              </TableCell>
              <TableCell className="text-right">
                <Money paise={l.rate} />
              </TableCell>
              <TableCell className="text-right">
                <Money paise={l.amount} />
              </TableCell>
              <TableCell className="text-right">{l.receivedQty}</TableCell>
              <TableCell className="text-right">{l.invoicedQty}</TableCell>
              <TableCell className="text-right font-medium">{l.balance}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {po.status === 'DRAFT' && level > 0 && (mine || level < po.required.level) && (
          <p className="text-sm text-muted-foreground" role="note">
            {mine ? t('materials.po.notYours') : t('materials.pr.aboveYou', { level: po.required.level })}
          </p>
        )}
        {po.status === 'DRAFT' && level >= po.required.level && !mine && (
          <Button className="min-h-11" disabled={busy} onClick={() => void run(() => approvePurchaseOrder(po.id), t('materials.po.approved'))}>
            <Check aria-hidden />
            {t('materials.common.approve')}
          </Button>
        )}
        <Can permission="procurement.po.create">
          {po.status === 'APPROVED' && (
            <Button className="min-h-11" disabled={busy} onClick={() => void run(() => sendPurchaseOrder(po.id), t('materials.po.sent'))}>
              <Send aria-hidden />
              {t('materials.po.send')}
            </Button>
          )}
          {po.status === 'SENT' && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => acknowledgePurchaseOrder(po.id), t('materials.po.acked'))}>
              {t('materials.po.acknowledge')}
            </Button>
          )}
          {RECEIVING.includes(po.status) && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('amend')}>
              {t('materials.po.amend')}
            </Button>
          )}
          {['DRAFT', 'APPROVED', 'SENT', 'ACKNOWLEDGED'].includes(po.status) && po.lines.every((l) => l.receivedQty === 0) && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('cancel')}>
              {t('materials.po.cancel')}
            </Button>
          )}
          {po.status === 'PARTIAL' && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('short')}>
              {t('materials.po.shortClose')}
            </Button>
          )}
        </Can>
        {RECEIVING.includes(po.status) && (
          <Can permission="procurement.grn.create">
            <Button asChild className="min-h-11">
              <Link to={`/procurement/pos/${po.id}/grn`}>
                <PackagePlus aria-hidden />
                {t('materials.grn.record')}
              </Link>
            </Button>
          </Can>
        )}
        {po.lines.some((l) => l.receivedQty > 0 || RECEIVING.includes(po.status)) && po.status !== 'CANCELLED' && po.status !== 'CLOSED' && (
          <Can permission="procurement.invoice.manage">
            <Button asChild variant="outline" className="min-h-11">
              <Link to={`/procurement/pos/${po.id}/invoice`}>
                <ReceiptText aria-hidden />
                {t('materials.inv.enter')}
              </Link>
            </Button>
          </Can>
        )}
      </div>

      {po.grns.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 font-semibold">{t('materials.grn.list')}</h2>
          <ul className="space-y-1 text-sm">
            {po.grns.map((g) => (
              <li key={g.id}>
                <span className="font-mono">{g.grnNo}</span> · {t('materials.grn.challan')} {g.invoiceNo} · <Money paise={g.total} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {(invoices.data?.items.length ?? 0) > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 font-semibold">{t('materials.inv.list')}</h2>
          <ul className="space-y-1 text-sm">
            {invoices.data?.items.map((i) => (
              <li key={i.id} className="flex items-center gap-2">
                <Link className="underline underline-offset-2" to={`/procurement/invoices/${i.id}`}>
                  {i.invoiceNo}
                </Link>
                <Money paise={i.total} />
                <Status value={i.status} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {po.revisions.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 font-semibold">{t('materials.po.versions')}</h2>
          <ul className="space-y-1 text-sm">
            {po.revisions.map((r) => (
              <li key={r.version}>
                v{r.version} · {r.by?.name ?? '—'} · <DateText value={r.at} withTime /> · {r.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('materials.po.cancelTitle', { no: po.poNo })}
        confirmLabel={t('materials.po.cancel')}
        pending={busy}
        onConfirm={(reason) => {
          setDialog(null);
          void run(() => cancelPurchaseOrder(po.id, { reason }), t('materials.po.cancelled'));
        }}
      />
      <ReasonDialog
        open={dialog === 'short'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('materials.po.shortTitle', { no: po.poNo })}
        confirmLabel={t('materials.po.shortClose')}
        pending={busy}
        onConfirm={(reason) => {
          setDialog(null);
          void run(() => shortClosePurchaseOrder(po.id, { reason }), t('materials.po.shortClosed'));
        }}
      />
      {dialog === 'amend' && <AmendDialog po={po} onClose={() => setDialog(null)} />}
    </div>
  );
}

const amendSchema = z.object({
  reason: z.string().trim().min(3, 'materials.validation.reason'),
  lines: z.array(
    z.object({
      qty: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'materials.validation.whole'),
      rate: z
        .string()
        .trim()
        .refine((s) => (parseRupees(s) ?? 0) > 0, 'materials.validation.amount'),
    }),
  ),
});
type AmendValues = z.input<typeof amendSchema>;

/** Change quantities / rates: a new version that needs approval again (the old one is kept). */
function AmendDialog({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useMatAction();
  const form = useForm<AmendValues, unknown, z.output<typeof amendSchema>>({
    resolver: zodResolver(amendSchema),
    defaultValues: { reason: '', lines: po.lines.map((l) => ({ qty: String(l.qty), rate: paiseToInput(l.rate) })) },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () =>
        amendPurchaseOrder(po.id, {
          reason: v.reason,
          lines: po.lines.map((l, k) => ({
            lineNo: l.lineNo,
            itemId: l.item.id,
            qty: Number(v.lines[k]!.qty),
            rate: parseRupees(v.lines[k]!.rate)!,
          })),
        }),
      t('materials.po.amended'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('materials.po.amendTitle', { no: po.poNo })}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t('materials.po.amendText')}</p>
          {po.lines.map((l, k) => (
            <div key={l.id} className="grid grid-cols-[1fr_7rem_10rem] items-end gap-2">
              <span className="pb-3 text-sm">{l.item.name}</span>
              <Input aria-label={t('materials.common.qtyOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.qty} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.qty`)} />
              <RupeeInput aria-label={t('materials.po.rateOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.rate} {...form.register(`lines.${k}.rate`)} />
            </div>
          ))}
          <FormField id="amend-reason" label={t('materials.common.reason')} error={errors.reason}>
            <Input id="amend-reason" className="h-11" {...form.register('reason')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('materials.po.amend')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
