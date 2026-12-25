import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import {
  approveVendorInvoice,
  cancelVendorInvoice,
  createVendorInvoice,
  payVendorInvoice,
  rematchVendorInvoice,
  useGetMsmeAgeing,
  useGetPurchaseOrder,
  useGetVendorInvoice,
  useListVendorInvoices,
} from '@/api/generated/materials/materials';
import type { ListVendorInvoicesStatus, PurchaseOrder, VendorInvoice } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { bpToPercentText, paiseToInput, parsePercentToBp, parseRupees } from '@/lib/rupees';
import { ListShell, MaterialsTabs, NativeSelect, Pager, Status } from './shared';
import { useMatAction } from './useMatAction';
import { invalidateMaterials, matchTone } from './utils';

const PAGE = 20;
const STATUSES = ['MATCHED', 'EXCEPTION', 'APPROVED', 'PAID', 'CANCELLED'] as const;
const today = () => new Date().toISOString().slice(0, 10);

/** /procurement/invoices: vendor bills, each 3-way matched (PO, GRN, invoice), plus the MSME 45-day ageing. */
export function InvoicesPage() {
  const { t } = useTranslation();
  const has = usePermissions();
  const [status, setStatus] = useState<'' | ListVendorInvoicesStatus>('');
  const [page, setPage] = useState(1);
  const q = useListVendorInvoices({ status: status || undefined, page, pageSize: PAGE }, { query: { placeholderData: keepPreviousData } });
  return (
    <div>
      <PageHeader title={t('materials.inv.title')} description={t('materials.inv.text')} />
      <MaterialsTabs />
      {has('procurement.reports') && <MsmeAgeing />}
      <NativeSelect
        className="mb-3 w-52"
        label={t('materials.common.status')}
        value={status}
        onChange={(v) => {
          setStatus(v as ListVendorInvoicesStatus | '');
          setPage(1);
        }}
      >
        <option value="">{t('materials.common.allStatuses')}</option>
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`materials.status.${s}`)}
          </option>
        ))}
      </NativeSelect>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('materials.inv.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.inv.no')}</TableHead>
              <TableHead>{t('materials.po.vendor')}</TableHead>
              <TableHead>{t('materials.po.no')}</TableHead>
              <TableHead>{t('materials.inv.due')}</TableHead>
              <TableHead className="text-right">{t('materials.po.total')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((i) => (
              <TableRow key={i.id}>
                <TableCell>
                  <Link className="underline underline-offset-2" to={`/procurement/invoices/${i.id}`}>
                    {i.invoiceNo}
                  </Link>
                </TableCell>
                <TableCell>
                  {i.vendor.name}
                  {i.isMsme && <span className="ml-2 text-xs font-semibold text-amber-700">MSME</span>}
                </TableCell>
                <TableCell className="font-mono">{i.po.poNo}</TableCell>
                <TableCell>
                  <DateText value={i.dueDate} />
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={i.total} />
                </TableCell>
                <TableCell>
                  <Status value={i.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
    </div>
  );
}

/** Unpaid MSME bills by due date: the law (MSMED Act s.15 / IT Act 43B(h)) wants them paid within 45 days. */
function MsmeAgeing() {
  const { t } = useTranslation();
  const q = useGetMsmeAgeing();
  if (q.isLoading) return <Skeleton className="mb-4 h-20 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { totals, rows } = q.data;
  const urgent = rows.filter((r) => r.bucket !== 'LATER');
  return (
    <section aria-labelledby="msme-h" className="mb-6 rounded-md border p-4">
      <h2 id="msme-h" className="mb-2 font-semibold">
        {t('materials.msme.title')}
      </h2>
      <dl className="mb-2 grid grid-cols-3 gap-4 text-sm">
        <div>
          <dt className="text-muted-foreground">{t('materials.msme.overdue')}</dt>
          <dd className="font-semibold text-red-700">
            <Money paise={totals.overdue} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.msme.due7')}</dt>
          <dd className="font-semibold text-amber-700">
            <Money paise={totals.due7} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.msme.later')}</dt>
          <dd className="font-semibold">
            <Money paise={totals.later} />
          </dd>
        </div>
      </dl>
      {urgent.length > 0 && (
        <ul className="space-y-1 text-sm">
          {urgent.map((r) => (
            <li key={r.invoiceId}>
              <Link className="underline underline-offset-2" to={`/procurement/invoices/${r.invoiceId}`}>
                {r.invoiceNo}
              </Link>{' '}
              · {r.vendor.name} · <Money paise={r.total} /> ·{' '}
              {r.daysToDue < 0 ? t('materials.msme.daysOver', { count: -r.daysToDue }) : t('materials.msme.daysLeft', { count: r.daysToDue })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const invSchema = z.object({
  invoiceNo: z.string().trim().min(1, 'validation.required'),
  invoiceDate: z.string().min(1, 'validation.required'),
  irn: z.string().trim(),
  lines: z.array(
    z.object({
      poLineId: z.string(),
      qty: z.string().trim().regex(/^\d{1,7}$/, 'materials.validation.whole'),
      rate: z
        .string()
        .trim()
        .refine((s) => parseRupees(s) !== null, 'materials.validation.amount'),
      gst: z
        .string()
        .trim()
        .refine((s) => parsePercentToBp(s) !== null, 'materials.validation.percent'),
    }),
  ),
}).refine((v) => v.lines.some((l) => Number(l.qty) > 0), { path: ['lines'], message: 'materials.validation.oneLine' });
type InvValues = z.input<typeof invSchema>;

/** /procurement/pos/:id/invoice: key in the vendor's bill. The API matches it against the PO and the GRNs. */
export function InvoiceNewPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetPurchaseOrder(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div>
      <PageHeader title={t('materials.inv.enterFor', { no: q.data.poNo })} description={t('materials.inv.enterText', { vendor: q.data.vendor.name })} />
      <MaterialsTabs />
      <InvoiceForm po={q.data} />
    </div>
  );
}

function InvoiceForm({ po }: { po: PurchaseOrder }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const lines = po.lines.filter((l) => l.receivedQty - l.invoicedQty > 0 || l.qty - l.invoicedQty > 0);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<InvValues, unknown, z.output<typeof invSchema>>({
    resolver: zodResolver(invSchema),
    defaultValues: {
      invoiceNo: '',
      invoiceDate: today(),
      irn: '',
      lines: lines.map((l) => ({
        poLineId: l.id,
        qty: String(Math.max(l.receivedQty - l.invoicedQty, 0)),
        rate: paiseToInput(l.rate),
        gst: bpToPercentText(l.gstRateBp),
      })),
    },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const inv = await createVendorInvoice({
        poId: po.id,
        invoiceNo: v.invoiceNo,
        invoiceDate: v.invoiceDate,
        ...(v.irn ? { irn: v.irn } : {}),
        lines: v.lines
          .filter((l) => Number(l.qty) > 0)
          .map((l) => ({ poLineId: l.poLineId, qty: Number(l.qty), rate: parseRupees(l.rate)!, gstRateBp: parsePercentToBp(l.gst)! })),
      });
      await invalidateMaterials(queryClient);
      void navigate(`/procurement/invoices/${inv.id}`);
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { invoiceNo: true } }));
    }
  });
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-4xl space-y-4">
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="inv-no" label={t('materials.inv.no')} error={errors.invoiceNo}>
          <Input id="inv-no" className="h-11" autoFocus {...form.register('invoiceNo')} />
        </FormField>
        <FormField id="inv-date" label={t('materials.inv.date')} error={errors.invoiceDate}>
          <Input id="inv-date" type="date" className="h-11" {...form.register('invoiceDate')} />
        </FormField>
        <FormField id="inv-irn" label={t('materials.grn.irn')}>
          <Input id="inv-irn" className="h-11" {...form.register('irn')} />
        </FormField>
      </div>
      {errors.lines?.message && (
        <p role="alert" className="text-sm text-destructive">
          {t(errors.lines.message)}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('materials.common.item')}</TableHead>
            <TableHead className="text-right">{t('materials.po.received')}</TableHead>
            <TableHead className="w-28">{t('materials.common.qty')}</TableHead>
            <TableHead className="w-40">{t('materials.po.rate')}</TableHead>
            <TableHead className="w-24">{t('materials.inv.gst')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l, k) => (
            <TableRow key={l.id}>
              <TableCell>{l.item.name}</TableCell>
              <TableCell className="text-right">
                {l.receivedQty} / {l.qty}
              </TableCell>
              <TableCell>
                <Input aria-label={t('materials.common.qtyOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.qty} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.qty`)} />
              </TableCell>
              <TableCell>
                <RupeeInput aria-label={t('materials.po.rateOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.rate} {...form.register(`lines.${k}.rate`)} />
              </TableCell>
              <TableCell>
                <Input aria-label={t('materials.rfq.gstOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.gst} className="h-11" inputMode="decimal" {...form.register(`lines.${k}.gst`)} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void navigate(-1)}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="min-h-11" disabled={isSubmitting}>
          {isSubmitting ? t('common.saving') : t('materials.inv.save')}
        </Button>
      </div>
    </form>
  );
}

/** /procurement/invoices/:id: the 3-way match line by line, then approve (with a reason for an exception) and pay. */
export function InvoicePage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetVendorInvoice(id);
  const { busy, run } = useMatAction();
  const [dialog, setDialog] = useState<'override' | 'cancel' | 'pay' | null>(null);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const inv = q.data;
  return (
    <div>
      <PageHeader
        title={t('materials.inv.titleOne', { no: inv.invoiceNo })}
        description={`${inv.vendor.name} · ${inv.po.poNo}`}
        actions={<Status value={inv.status} />}
      />
      <MaterialsTabs />
      <dl className="mb-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{t('materials.inv.date')}</dt>
          <dd>
            <DateText value={inv.invoiceDate} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.inv.due')}</dt>
          <dd>
            <DateText value={inv.dueDate} />
            {inv.isMsme && <span className="ml-2 text-xs font-semibold text-amber-700">MSME</span>}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.inv.taxableGst')}</dt>
          <dd>
            <Money paise={inv.taxable} /> + <Money paise={inv.gst} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.po.total')}</dt>
          <dd className="font-semibold">
            <Money paise={inv.total} />
          </dd>
        </div>
      </dl>
      <MatchTable inv={inv} />
      {inv.overrideReason && (
        <p className="mt-3 text-sm">
          {t('materials.inv.overrideBy', { name: inv.approvedBy?.name ?? '—' })}: {inv.overrideReason}
        </p>
      )}
      {inv.paidOn && (
        <p className="mt-3 text-sm">
          {t('materials.inv.paidText')} <DateText value={inv.paidOn} /> · UTR {inv.utr}
        </p>
      )}
      {inv.cancelReason && <p className="mt-3 rounded-md bg-muted p-3 text-sm">{inv.cancelReason}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Can permission="procurement.invoice.manage">
          {inv.status === 'MATCHED' && (
            <Button className="min-h-11" disabled={busy} onClick={() => void run(() => approveVendorInvoice(inv.id, {}), t('materials.inv.approved'))}>
              {t('materials.common.approve')}
            </Button>
          )}
          {inv.status === 'EXCEPTION' && (
            <>
              <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => rematchVendorInvoice(inv.id), t('materials.inv.rematched'))}>
                {t('materials.inv.rematch')}
              </Button>
              <Button className="min-h-11" disabled={busy} onClick={() => setDialog('override')}>
                {t('materials.inv.override')}
              </Button>
            </>
          )}
          {(inv.status === 'MATCHED' || inv.status === 'EXCEPTION') && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('cancel')}>
              {t('materials.inv.cancel')}
            </Button>
          )}
        </Can>
        <Can permission="procurement.invoice.pay">
          {inv.status === 'APPROVED' && (
            <Button className="min-h-11" disabled={busy} onClick={() => setDialog('pay')}>
              {t('materials.inv.pay')}
            </Button>
          )}
        </Can>
      </div>
      <ReasonDialog
        open={dialog === 'override'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('materials.inv.overrideTitle')}
        confirmLabel={t('materials.inv.override')}
        pending={busy}
        onConfirm={(overrideReason) => {
          setDialog(null);
          void run(() => approveVendorInvoice(inv.id, { overrideReason }), t('materials.inv.approved'));
        }}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('materials.inv.cancelTitle', { no: inv.invoiceNo })}
        confirmLabel={t('materials.inv.cancel')}
        pending={busy}
        onConfirm={(reason) => {
          setDialog(null);
          void run(() => cancelVendorInvoice(inv.id, { reason }), t('materials.inv.cancelled'));
        }}
      />
      {dialog === 'pay' && <PayDialog inv={inv} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Invoice line against the PO: qty and rate side by side, the result in a badge with its detail. */
function MatchTable({ inv }: { inv: VendorInvoice }) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('materials.common.item')}</TableHead>
          <TableHead className="text-right">{t('materials.common.qty')}</TableHead>
          <TableHead className="text-right">{t('materials.inv.rateBilled')}</TableHead>
          <TableHead className="text-right">{t('materials.inv.ratePo')}</TableHead>
          <TableHead className="text-right">{t('materials.inv.gst')}</TableHead>
          <TableHead className="text-right">{t('materials.po.amount')}</TableHead>
          <TableHead>{t('materials.inv.match')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {inv.lines.map((l) => (
          <TableRow key={l.id}>
            <TableCell>{l.item.name}</TableCell>
            <TableCell className="text-right">{l.qty}</TableCell>
            <TableCell className={l.rate !== l.poRate ? 'text-right font-semibold text-red-700' : 'text-right'}>
              <Money paise={l.rate} />
            </TableCell>
            <TableCell className="text-right">
              <Money paise={l.poRate} />
            </TableCell>
            <TableCell className={l.gstRateBp !== l.poGstRateBp ? 'text-right font-semibold text-red-700' : 'text-right'}>
              {bpToPercentText(l.gstRateBp)}%
            </TableCell>
            <TableCell className="text-right">
              <Money paise={l.amount} />
            </TableCell>
            <TableCell>
              <StatusBadge tone={matchTone(l.result)}>{t(`materials.match.${l.result}`)}</StatusBadge>
              {l.detail && <div className="text-xs text-muted-foreground">{l.detail}</div>}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const paySchema = z.object({
  paidOn: z.string().min(1, 'validation.required'),
  utr: z.string().trim().min(6, 'materials.validation.utr'),
  erpVoucher: z.string().trim(),
});

function PayDialog({ inv, onClose }: { inv: VendorInvoice; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useMatAction();
  const form = useForm<z.input<typeof paySchema>, unknown, z.output<typeof paySchema>>({
    resolver: zodResolver(paySchema),
    defaultValues: { paidOn: today(), utr: '', erpVoucher: '' },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () => payVendorInvoice(inv.id, { paidOn: v.paidOn, utr: v.utr, ...(v.erpVoucher ? { erpVoucher: v.erpVoucher } : {}) }),
      t('materials.inv.paid'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('materials.inv.payTitle', { no: inv.invoiceNo })}</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            <Money paise={inv.total} className="font-semibold" /> · {inv.vendor.name}
          </p>
          <FormField id="pay-on" label={t('materials.inv.paidOn')} error={errors.paidOn}>
            <Input id="pay-on" type="date" className="h-11" {...form.register('paidOn')} />
          </FormField>
          <FormField id="pay-utr" label={t('materials.inv.utr')} error={errors.utr}>
            <Input id="pay-utr" className="h-11" autoFocus {...form.register('utr')} />
          </FormField>
          <FormField id="pay-erp" label={t('materials.inv.erpVoucher')}>
            <Input id="pay-erp" className="h-11" {...form.register('erpVoucher')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('materials.inv.pay')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
