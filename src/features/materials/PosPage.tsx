import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import {
  createPurchaseOrder,
  useGetRequisition,
  useGetRfq,
  useListPurchaseOrders,
} from '@/api/generated/materials/materials';
import type { ListPurchaseOrdersStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { ItemPicker, ListShell, MaterialsTabs, NativeSelect, Pager, Status, VendorSelect } from './shared';
import { invalidateMaterials, lineValue } from './utils';

const PAGE = 20;
const STATUSES = ['DRAFT', 'APPROVED', 'SENT', 'ACKNOWLEDGED', 'PARTIAL', 'RECEIVED', 'CLOSED', 'SHORT_CLOSED', 'CANCELLED'] as const;

/** /procurement/pos: purchase orders. */
export function PosPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'' | ListPurchaseOrdersStatus>('');
  const [page, setPage] = useState(1);
  const q = useListPurchaseOrders({ status: status || undefined, page, pageSize: PAGE }, { query: { placeholderData: keepPreviousData } });
  return (
    <div>
      <PageHeader
        title={t('materials.po.title')}
        description={t('materials.po.text')}
        actions={
          <Can permission="procurement.po.create">
            <Button asChild className="min-h-11">
              <Link to="/procurement/pos/new">
                <Plus aria-hidden />
                {t('materials.po.new')}
              </Link>
            </Button>
          </Can>
        }
      />
      <MaterialsTabs />
      <NativeSelect
        className="mb-3 w-52"
        label={t('materials.common.status')}
        value={status}
        onChange={(v) => {
          setStatus(v as ListPurchaseOrdersStatus | '');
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
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('materials.po.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.po.no')}</TableHead>
              <TableHead>{t('materials.po.vendor')}</TableHead>
              <TableHead>{t('materials.common.date')}</TableHead>
              <TableHead>{t('materials.po.deliverBy')}</TableHead>
              <TableHead className="text-right">{t('materials.po.total')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link className="font-mono underline underline-offset-2" to={`/procurement/pos/${p.id}`}>
                    {p.poNo}
                  </Link>
                  {p.version > 1 && <span className="ml-2 text-xs text-muted-foreground">v{p.version}</span>}
                </TableCell>
                <TableCell>{p.vendor.name}</TableCell>
                <TableCell>
                  <DateText value={p.createdAt} />
                </TableCell>
                <TableCell>{p.deliveryBy ? <DateText value={p.deliveryBy} /> : '—'}</TableCell>
                <TableCell className="text-right">
                  <Money paise={p.total} />
                </TableCell>
                <TableCell>
                  <Status value={p.status} />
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

const poSchema = z.object({
  vendorId: z.string().min(1, 'materials.validation.vendor'),
  deliveryBy: z.string(),
  note: z.string().trim(),
  lines: z
    .array(
      z.object({
        itemId: z.string(),
        name: z.string(),
        unit: z.string(),
        prLineId: z.string(),
        qty: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'materials.validation.whole'),
        rate: z
          .string()
          .trim()
          .refine((s) => (parseRupees(s) ?? 0) > 0, 'materials.validation.amount'),
      }),
    )
    .min(1, 'materials.validation.oneLine'),
});
type PoValues = z.input<typeof poSchema>;

/**
 * /procurement/pos/new[?prId=|?rfqId=]: a PO. From a PR its open lines come in with the estimate as the rate; from
 * an awarded RFQ the vendor and the quoted rates come in. The API refuses rates above a contract, the awarded quote
 * or the NPPA cap, and vendors with KYC gaps.
 */
export function PoNewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const prId = params.get('prId') ?? '';
  const rfqId = params.get('rfqId') ?? '';
  const pr = useGetRequisition(prId, { query: { enabled: !!prId } });
  const rfq = useGetRfq(rfqId, { query: { enabled: !!rfqId } });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PoValues, unknown, z.output<typeof poSchema>>({
    resolver: zodResolver(poSchema),
    defaultValues: { vendorId: '', deliveryBy: '', note: '', lines: [] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current) return;
    if (pr.data) {
      filled.current = true;
      form.setValue(
        'lines',
        pr.data.lines
          .filter((l) => l.orderedQty < l.qty)
          .map((l) => ({
            itemId: l.item.id,
            name: l.item.name,
            unit: l.item.unit,
            prLineId: l.id,
            qty: String(l.qty - l.orderedQty),
            rate: l.estRate ? paiseToInput(l.estRate) : '',
          })),
      );
    } else if (rfq.data?.awardedVendor && rfq.data.quotes) {
      filled.current = true;
      const quote = rfq.data.quotes.find((q) => q.vendor.id === rfq.data!.awardedVendor!.id);
      form.setValue('vendorId', rfq.data.awardedVendor.id);
      form.setValue(
        'lines',
        rfq.data.lines.map((l) => ({
          itemId: l.item.id,
          name: l.item.name,
          unit: l.item.unit,
          prLineId: l.prLineId ?? '',
          qty: String(l.qty),
          rate: paiseToInput(quote?.lines.find((x) => x.rfqLineId === l.id)?.rate ?? 0),
        })),
      );
    }
  }, [pr.data, rfq.data, form]);
  const { errors, isSubmitting } = form.formState;
  const watched = useWatch({ control: form.control, name: 'lines' });
  const wVendorId = useWatch({ control: form.control, name: 'vendorId' });
  const taxable = watched.reduce((s, l) => s + lineValue(Number(l.qty) || 0, parseRupees(l.rate) ?? 0), 0);
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const po = await createPurchaseOrder({
        vendorId: v.vendorId,
        ...(prId ? { prId } : {}),
        ...(rfqId ? { rfqId } : {}),
        ...(v.deliveryBy ? { deliveryBy: v.deliveryBy } : {}),
        ...(v.note ? { note: v.note } : {}),
        lines: v.lines.map((l) => ({
          itemId: l.itemId,
          qty: Number(l.qty),
          rate: parseRupees(l.rate)!,
          ...(l.prLineId ? { prLineId: l.prLineId } : {}),
        })),
      });
      await invalidateMaterials(queryClient);
      void navigate(`/procurement/pos/${po.id}`);
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { vendorId: true } }));
    }
  });
  return (
    <div>
      <PageHeader
        title={t('materials.po.new')}
        description={pr.data ? t('materials.po.fromPr', { no: pr.data.prNo }) : rfq.data ? t('materials.po.fromRfq', { no: rfq.data.rfqNo }) : t('materials.po.newText')}
      />
      <MaterialsTabs />
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-4xl space-y-4">
        {formError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <FormField id="po-vendor" label={t('materials.po.vendor')} error={errors.vendorId}>
            <VendorSelect id="po-vendor" value={wVendorId} onChange={(v) => form.setValue('vendorId', v, { shouldValidate: true })} />
          </FormField>
          <FormField id="po-delivery" label={t('materials.po.deliverBy')}>
            <Input id="po-delivery" type="date" className="h-11" {...form.register('deliveryBy')} />
          </FormField>
        </div>
        {!prId && !rfqId && (
          <ItemPicker
            onPick={(item) => {
              if (!form.getValues('lines').some((l) => l.itemId === item.id))
                lines.append({ itemId: item.id, name: item.name, unit: item.unit, prLineId: '', qty: '1', rate: '' });
            }}
          />
        )}
        {errors.lines?.message && (
          <p role="alert" className="text-sm text-destructive">
            {t(errors.lines.message)}
          </p>
        )}
        {lines.fields.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('materials.common.item')}</TableHead>
                <TableHead className="w-32">{t('materials.common.qty')}</TableHead>
                <TableHead className="w-44">{t('materials.po.rate')}</TableHead>
                <TableHead className="text-right">{t('materials.po.value')}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.fields.map((f, k) => (
                <TableRow key={f.id}>
                  <TableCell>
                    {f.name} <span className="text-xs text-muted-foreground">{f.unit}</span>
                  </TableCell>
                  <TableCell>
                    <Input
                      aria-label={t('materials.common.qtyOf', { name: f.name })}
                      aria-invalid={!!errors.lines?.[k]?.qty}
                      className="h-11"
                      inputMode="numeric"
                      {...form.register(`lines.${k}.qty`)}
                    />
                  </TableCell>
                  <TableCell>
                    <RupeeInput aria-label={t('materials.po.rateOf', { name: f.name })} aria-invalid={!!errors.lines?.[k]?.rate} {...form.register(`lines.${k}.rate`)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money paise={lineValue(Number(watched[k]?.qty) || 0, parseRupees(watched[k]?.rate ?? '') ?? 0)} />
                  </TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t('materials.common.removeLine', { name: f.name })} onClick={() => lines.remove(k)}>
                      <Trash2 aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <p className="text-right text-sm">
          {t('materials.po.taxableBeforeGst')} <Money paise={taxable} className="font-semibold" />
        </p>
        <FormField id="po-note" label={t('materials.po.note')}>
          <Textarea id="po-note" rows={2} {...form.register('note')} />
        </FormField>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void navigate(-1)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" className="min-h-11" disabled={isSubmitting}>
            {isSubmitting ? t('common.saving') : t('materials.po.save')}
          </Button>
        </div>
      </form>
    </div>
  );
}
