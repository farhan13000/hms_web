import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { CircleCheck, PackageCheck, Save, Trash2, X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useFieldArray, useForm, useWatch, type FieldError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import type { SaveStockGrnRequest, StockGrn, StockItem } from '@/api/generated/model';
import {
  getGetStockGrnQueryKey,
  useCancelStockGrn,
  useCreateStockGrn,
  useFinalizeStockGrn,
  useGetStockGrn,
  lookupStockItem,
  useListStockSuppliers,
  useUpdateStockGrn,
} from '@/api/generated/stock/stock';
import { isNetworkError, problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { bpText, invoiceTone } from '@/features/billing/utils';
import { NativeSelect } from '@/features/patients/fields';
import { errorText } from '@/lib/form-errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { cn } from '@/lib/utils';
import i18n from '@/i18n';
import { invalidateStock } from './cache';
import { ItemSearch } from './ItemSearch';
import { expiryText, lineErrors, parseExpiry } from './utils';

/** The grid's cells after the item, in Enter order. */
const COLS = ['batchNo', 'expiry', 'qty', 'freeQty', 'rate', 'mrp'] as const;
type Col = (typeof COLS)[number];

const count = /^\d{1,6}$/;
const Row = z
  .object({
    itemId: z.string(),
    itemName: z.string(),
    gstRateBp: z.number().nullable(),
    batchNo: z.string().trim().toUpperCase(),
    expiry: z.string().trim(),
    qty: z.string().trim(),
    freeQty: z.string().trim(),
    rate: z.string().trim(),
    mrp: z.string().trim(),
  })
  .superRefine((r, ctx) => {
    if (isBlank(r)) return;
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!r.itemId) issue('itemId', 'stock.grn.errors.item');
    if (!r.batchNo || r.batchNo.length > 30) issue('batchNo', 'stock.grn.errors.batch');
    if (!parseExpiry(r.expiry)) issue('expiry', 'stock.grn.errors.expiry');
    if (!count.test(r.qty)) issue('qty', 'stock.errors.wholeNumber');
    if (r.freeQty && !count.test(r.freeQty)) issue('freeQty', 'stock.errors.wholeNumber');
    if (count.test(r.qty) && Number(r.qty) + Number(r.freeQty || 0) < 1)
      issue('qty', 'stock.grn.errors.units');
    if (parseRupees(r.rate) === null) issue('rate', 'masters.errors.rupees');
    if (parseRupees(r.mrp) === null) issue('mrp', 'masters.errors.rupees');
  });
type RowValues = z.input<typeof Row>;
const isBlank = (r: RowValues) =>
  !r.itemId && [r.batchNo, r.expiry, r.qty, r.freeQty, r.rate, r.mrp].every((v) => v.trim() === '');

const schema = z.object({
  supplierId: z.string().min(1, 'stock.grn.errors.supplier'),
  invoiceNo: z.string().trim().min(1, 'stock.grn.errors.invoiceNo').max(40, 'masters.errors.tooLong'),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'stock.grn.errors.invoiceDate'),
  invoiceTotal: z.string().refine((v) => v.trim() === '' || parseRupees(v) !== null, 'masters.errors.rupees'),
  note: z.string().trim().max(500, 'masters.errors.tooLong'),
  rows: z.array(Row).refine((rows) => rows.some((r) => !isBlank(r)), 'stock.grn.errors.noLines'),
});
type Values = z.input<typeof schema>;

const emptyRow = (): RowValues => ({
  itemId: '',
  itemName: '',
  gstRateBp: null,
  batchNo: '',
  expiry: '',
  qty: '',
  freeQty: '',
  rate: '',
  mrp: '',
});

/** /stock/grns/new and /stock/grns/:id: a draft opens in the editor, a final or cancelled GRN read-only. */
export function GrnPage() {
  const { id } = useParams();
  return id ? <GrnLoader id={id} /> : <GrnEditor />;
}

function GrnLoader({ id }: { id: string }) {
  const grn = useGetStockGrn(id, { query: { retry: false } });
  if (grn.isLoading) return <Skeleton className="h-96 w-full" />;
  if (grn.isError || !grn.data) return <ErrorState error={grn.error} onRetry={() => void grn.refetch()} />;
  return grn.data.status === 'DRAFT' ? (
    <GrnEditor key={grn.data.id} grn={grn.data} />
  ) : (
    <GrnView grn={grn.data} />
  );
}

/**
 * The GRN entry grid (spec: fast keyboard entry). Enter moves to the next cell; Enter in the last cell of the last
 * row starts a new row at its item search. Save sends the draft; the API works out each line's GST and the totals,
 * which must match the supplier's invoice total before the GRN can be finalized (posted to stock).
 */
function GrnEditor({ grn }: { grn?: StockGrn }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const canReceive = usePermission('stock.receive');
  const suppliers = useListStockSuppliers(
    { active: 'true', page: 1, pageSize: 100 },
    { query: { staleTime: 60_000 } },
  );
  const create = useCreateStockGrn();
  const update = useUpdateStockGrn();
  const finalize = useFinalizeStockGrn();
  const cancel = useCancelStockGrn();
  const [saved, setSaved] = useState<StockGrn | null>(grn ?? null);
  /** saved.lines[k] came from form row savedRows[k] (blank rows are not sent). */
  const [savedRows, setSavedRows] = useState<number[]>(() => grn?.lines.map((_, k) => k) ?? []);
  const [formError, setFormError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const initialTotal = (location.state as { invoiceTotal?: string } | null)?.invoiceTotal ?? '';
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      supplierId: grn?.supplier.id ?? '',
      invoiceNo: grn?.invoiceNo ?? '',
      invoiceDate: grn?.invoiceDate ?? '',
      invoiceTotal: initialTotal,
      note: grn?.note ?? '',
      rows: [
        ...(grn?.lines ?? []).map((l) => ({
          itemId: l.itemId,
          itemName: l.itemName,
          gstRateBp: l.gstRateBp,
          batchNo: l.batchNo,
          expiry: expiryText(l.expiry),
          qty: String(l.qty),
          freeQty: l.freeQty ? String(l.freeQty) : '',
          rate: paiseToInput(l.rate),
          mrp: paiseToInput(l.mrp),
        })),
        emptyRow(),
      ],
    },
  });
  const rows = useFieldArray({ control: form.control, name: 'rows' });
  const values = useWatch({ control: form.control, name: 'rows' });
  const invoiceTotalText = useWatch({ control: form.control, name: 'invoiceTotal' });
  const { errors, isDirty, isSubmitting } = form.formState;
  // the invoice total only helps the check; it is not part of the GRN, so typing it does not make the grid dirty
  const changed = isDirty && Object.keys(form.formState.dirtyFields).some((k) => k !== 'invoiceTotal');

  // Focus moves at once when the cell is there, so fast typing (a scanner) never lands in the wrong cell; a row
  // that is still being added gets focus right after it renders.
  const focusCell = (row: number, col: Col | 'item') => {
    const find = () =>
      document.querySelector<HTMLElement>(
        col === 'item' ? `[data-cell="${row}:item"] input` : `[data-cell="${row}:${col}"]`,
      );
    const el = find();
    if (el) el.focus();
    else setTimeout(() => find()?.focus(), 0);
  };

  const onCellKey = (e: KeyboardEvent<HTMLInputElement>, row: number, col: Col) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const next = COLS.indexOf(col) + 1;
    if (next < COLS.length) return focusCell(row, COLS[next]!);
    if (row === rows.fields.length - 1) rows.append(emptyRow(), { shouldFocus: false });
    focusCell(row + 1, values[row + 1]?.itemId ? 'batchNo' : 'item');
  };

  const pickItem = (row: number, item: StockItem) => {
    form.setValue(`rows.${row}.itemId`, item.id, { shouldDirty: true });
    form.setValue(`rows.${row}.itemName`, [item.name, item.strength].filter(Boolean).join(' '), {
      shouldDirty: true,
    });
    form.setValue(`rows.${row}.gstRateBp`, item.gstRateBp, { shouldDirty: true });
    form.clearErrors(`rows.${row}.itemId`);
    if (row === rows.fields.length - 1) rows.append(emptyRow(), { shouldFocus: false });
    focusCell(row, 'batchNo');
  };

  /** Shows an API error: line messages in their cells, header fields on their field, the rest at the top. */
  const showError = (error: unknown, sentRows: number[]) => {
    const problem = problemOf(error);
    if (problem?.code === 'DUPLICATE_SUPPLIER_INVOICE') {
      form.setError('invoiceNo', { message: 'stock.grn.errors.duplicate' }, { shouldFocus: true });
      return;
    }
    const byRow = lineErrors(problem);
    let placed = false;
    for (const [k, fields] of Object.entries(byRow)) {
      for (const [field, message] of Object.entries(fields)) {
        const row = sentRows[Number(k)];
        if (
          Number(k) >= 0 &&
          row !== undefined &&
          (COLS as readonly string[]).concat('itemId').includes(field)
        ) {
          form.setError(`rows.${row}.${field as Col}`, { message });
          placed = true;
        } else if (['supplierId', 'invoiceNo', 'invoiceDate', 'note'].includes(field)) {
          form.setError(field as 'supplierId', { message });
          placed = true;
        }
      }
    }
    setFormError(
      isNetworkError(error)
        ? t('errors.network')
        : placed && problem?.code === 'VALIDATION_FAILED'
          ? null
          : (problem?.detail ?? t('errors.generic')),
    );
  };

  const save = form.handleSubmit(async (v) => {
    setFormError(null);
    const sentRows: number[] = [];
    const lines: SaveStockGrnRequest['lines'] = [];
    v.rows.forEach((r, i) => {
      if (isBlank(r)) return;
      sentRows.push(i);
      lines.push({
        itemId: r.itemId,
        batchNo: r.batchNo.trim().toUpperCase(),
        expiry: parseExpiry(r.expiry)!,
        qty: Number(r.qty),
        freeQty: Number(r.freeQty || 0),
        rate: parseRupees(r.rate)!,
        mrp: parseRupees(r.mrp)!,
      });
    });
    const data: SaveStockGrnRequest = {
      supplierId: v.supplierId,
      invoiceNo: v.invoiceNo.trim(),
      invoiceDate: v.invoiceDate,
      ...(v.note.trim() ? { note: v.note.trim() } : {}),
      lines,
    };
    try {
      const res = saved
        ? await update.mutateAsync({ id: saved.id, data })
        : await create.mutateAsync({ data });
      queryClient.setQueryData(getGetStockGrnQueryKey(res.id), res);
      await invalidateStock(queryClient);
      toast.success(t('stock.grn.saved'));
      if (!saved) {
        // the new draft gets its own address; the typed invoice total goes along (it is not stored)
        void navigate(`/stock/grns/${res.id}`, { replace: true, state: { invoiceTotal: v.invoiceTotal } });
        return;
      }
      setSaved(res);
      setSavedRows(sentRows);
      form.reset(form.getValues());
    } catch (error) {
      showError(error, sentRows);
    }
  });

  const invoiceTotal = invoiceTotalText.trim() ? parseRupees(invoiceTotalText) : null;
  const difference = saved && invoiceTotal !== null ? saved.total - invoiceTotal : null;
  // the supplier's bill is rounded to the rupee: a difference under ₹1 is its round-off
  const matches = difference !== null && Math.abs(difference) < 100;

  const doFinalize = async () => {
    if (!saved) return;
    setFormError(null);
    try {
      const res = await finalize.mutateAsync({ id: saved.id });
      toast.success(t('stock.grn.finalized', { no: res.grnNo }));
      queryClient.setQueryData(getGetStockGrnQueryKey(res.id), res);
      await invalidateStock(queryClient);
    } catch (error) {
      showError(error, savedRows);
    }
  };

  const amountOf = (row: number) => {
    if (!saved || changed) return null;
    const k = savedRows.indexOf(row);
    return k >= 0 ? saved.lines[k] : null;
  };
  const cellError = (row: number, col: Col | 'itemId') =>
    (errors.rows?.[row] as Partial<Record<Col | 'itemId', FieldError>> | undefined)?.[col];

  return (
    <div className="space-y-4">
      <PageHeader
        title={saved ? t('stock.grn.draftTitle') : t('stock.grn.new')}
        description={t('stock.grn.editorText')}
        actions={
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/stock/grns">{t('stock.grn.backToList')}</Link>
          </Button>
        }
      />
      <form noValidate onSubmit={(e) => void save(e)} className="space-y-4">
        {formError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormField id="grn-supplier" label={t('stock.grn.supplier')} error={errors.supplierId}>
            <NativeSelect
              id="grn-supplier"
              autoFocus={!grn}
              emptyLabel={t('stock.grn.chooseSupplier')}
              options={[
                ...(grn && !suppliers.data?.items.some((s) => s.id === grn.supplier.id)
                  ? [[grn.supplier.id, grn.supplier.name] as [string, string]]
                  : []),
                ...(suppliers.data?.items ?? []).map((s) => [s.id, s.name] as [string, string]),
              ]}
              aria-invalid={!!errors.supplierId}
              {...form.register('supplierId')}
            />
          </FormField>
          <FormField id="grn-invoiceNo" label={t('stock.grn.invoiceNo')} error={errors.invoiceNo}>
            <Input
              id="grn-invoiceNo"
              className="h-11 font-mono"
              aria-invalid={!!errors.invoiceNo}
              {...form.register('invoiceNo')}
            />
          </FormField>
          <FormField id="grn-invoiceDate" label={t('stock.grn.invoiceDate')} error={errors.invoiceDate}>
            <Input
              id="grn-invoiceDate"
              type="date"
              className="h-11"
              aria-invalid={!!errors.invoiceDate}
              {...form.register('invoiceDate')}
            />
          </FormField>
          <FormField
            id="grn-invoiceTotal"
            label={t('stock.grn.invoiceTotal')}
            error={errors.invoiceTotal}
            hint={t('stock.grn.invoiceTotalHint')}
          >
            <Input
              id="grn-invoiceTotal"
              inputMode="decimal"
              className="h-11"
              aria-invalid={!!errors.invoiceTotal}
              {...form.register('invoiceTotal')}
            />
          </FormField>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[64rem] text-sm" aria-label={t('stock.grn.lines')}>
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="w-8 px-2 py-2">#</th>
                <th className="min-w-64 px-2 py-2">{t('stock.grn.item')}</th>
                {COLS.map((c) => (
                  <th key={c} className="px-2 py-2">
                    {t(`stock.grn.cols.${c}`)}
                  </th>
                ))}
                <th className="px-2 py-2">{t('stock.grn.cols.gst')}</th>
                <th className="px-2 py-2 text-right">{t('stock.grn.cols.amount')}</th>
                <th className="w-10 px-2 py-2">
                  <span className="sr-only">{t('common.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.fields.map((f, i) => {
                const v = values[i];
                const line = amountOf(i);
                const itemError = errorText(cellError(i, 'itemId')?.message);
                return (
                  <tr key={f.id} className="border-t align-top">
                    <td className="px-2 py-2 text-muted-foreground">{i + 1}</td>
                    <td className="px-2 py-1">
                      {v?.itemId ? (
                        <div className="flex min-h-10 items-center gap-2">
                          <span className="font-medium">{v.itemName}</span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('stock.grn.changeItem', { row: i + 1 })}
                            onClick={() => {
                              form.setValue(`rows.${i}.itemId`, '', { shouldDirty: true });
                              focusCell(i, 'item');
                            }}
                          >
                            <X aria-hidden />
                          </Button>
                        </div>
                      ) : (
                        <div data-cell={`${i}:item`}>
                          <ItemSearch
                            label={t('stock.grn.cellLabel', { col: t('stock.grn.item'), row: i + 1 })}
                            onPick={(item) => pickItem(i, item)}
                            onSubmitText={async (code) => {
                              // a scanned barcode: exactly that item, even before the search list loads
                              try {
                                pickItem(i, (await lookupStockItem({ code })).item);
                                return true;
                              } catch {
                                return false;
                              }
                            }}
                          />
                        </div>
                      )}
                      {itemError && <p className="mt-1 text-xs text-destructive">{itemError}</p>}
                    </td>
                    {COLS.map((c) => {
                      const err = errorText(cellError(i, c)?.message);
                      return (
                        <td key={c} className="px-1 py-1">
                          <Input
                            data-cell={`${i}:${c}`}
                            aria-label={t('stock.grn.cellLabel', {
                              col: t(`stock.grn.cols.${c}`),
                              row: i + 1,
                            })}
                            aria-invalid={!!err}
                            inputMode={
                              c === 'batchNo'
                                ? undefined
                                : c === 'rate' || c === 'mrp'
                                  ? 'decimal'
                                  : 'numeric'
                            }
                            placeholder={c === 'expiry' ? 'MM/YY' : undefined}
                            className={cn(
                              'h-10',
                              c === 'batchNo'
                                ? 'w-32 font-mono uppercase'
                                : c === 'expiry'
                                  ? 'w-24'
                                  : 'w-24 text-right',
                            )}
                            onKeyDown={(e) => onCellKey(e, i, c)}
                            {...form.register(`rows.${i}.${c}`)}
                          />
                          {err && <p className="mt-1 max-w-32 text-xs text-destructive">{err}</p>}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2 whitespace-nowrap">
                      {v?.gstRateBp !== null && v?.gstRateBp !== undefined && bpText(v.gstRateBp)}
                    </td>
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      {line && <Money paise={line.amount} />}
                    </td>
                    <td className="px-1 py-1">
                      {!(v && isBlank(v) && i === rows.fields.length - 1) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t('stock.grn.removeRow', { row: i + 1 })}
                          onClick={() => {
                            rows.remove(i);
                            if (rows.fields.length === 1) rows.append(emptyRow());
                          }}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {errors.rows?.root?.message || errors.rows?.message ? (
          <p role="alert" className="text-sm text-destructive">
            {errorText(errors.rows.root?.message ?? errors.rows.message)}
          </p>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
          <FormField id="grn-note" label={t('stock.grn.note')} error={errors.note}>
            <Input id="grn-note" className="h-11" {...form.register('note')} />
          </FormField>
          <Card>
            <CardHeader>
              <CardTitle>{t('stock.grn.totals')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {saved && !changed ? (
                <dl className="space-y-1">
                  <TotalRow label={t('stock.grn.taxable')} paise={saved.taxable} />
                  <TotalRow label={t('stock.grn.gst')} paise={saved.gst} />
                  <TotalRow label={t('stock.grn.total')} paise={saved.total} strong />
                  {invoiceTotal !== null && (
                    <TotalRow label={t('stock.grn.invoiceTotal')} paise={invoiceTotal} />
                  )}
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">{t('stock.grn.saveForTotals')}</p>
              )}
              {saved && !changed && difference !== null && (
                <p
                  role="status"
                  className={cn(
                    'rounded-md p-2 text-sm font-medium',
                    matches ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-950',
                  )}
                >
                  {matches ? (
                    <>
                      <CircleCheck className="mr-1 inline size-4" aria-hidden />
                      {t('stock.grn.matches')}
                    </>
                  ) : (
                    t(difference > 0 ? 'stock.grn.moreThanInvoice' : 'stock.grn.lessThanInvoice', {
                      amount: paiseToInput(Math.abs(difference)),
                    })
                  )}
                </p>
              )}
              {saved && !changed && invoiceTotal === null && (
                <p className="text-sm text-amber-900">{t('stock.grn.enterInvoiceTotal')}</p>
              )}
            </CardContent>
          </Card>
        </div>

        {canReceive && (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" disabled={isSubmitting}>
              <Save aria-hidden />
              {isSubmitting ? t('common.saving') : t('stock.grn.save')}
            </Button>
            <Button
              type="button"
              variant="default"
              className="min-h-11 bg-pharmacy hover:bg-pharmacy/90"
              disabled={!saved || changed || !matches || finalize.isPending || isSubmitting}
              onClick={() => void doFinalize()}
            >
              <PackageCheck aria-hidden />
              {finalize.isPending ? t('common.saving') : t('stock.grn.finalize')}
            </Button>
            {saved && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={() => setCancelling(true)}
              >
                {t('stock.grn.cancelDraft')}
              </Button>
            )}
          </div>
        )}
      </form>
      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('stock.grn.cancelTitle')}
        confirmLabel={t('stock.grn.cancelDraft')}
        pending={cancel.isPending}
        onConfirm={(reason) => {
          if (!saved) return;
          cancel
            .mutateAsync({ id: saved.id, data: { reason } })
            .then(async (res) => {
              queryClient.setQueryData(getGetStockGrnQueryKey(res.id), res);
              await invalidateStock(queryClient);
              setCancelling(false);
            })
            .catch((error: unknown) => {
              setCancelling(false);
              setFormError(problemOf(error)?.detail ?? i18n.t('errors.generic'));
            });
        }}
      />
    </div>
  );
}

function TotalRow({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'text-base font-semibold')}>
      <dt>{label}</dt>
      <dd>
        <Money paise={paise} />
      </dd>
    </div>
  );
}

/** A finalized or cancelled GRN: what reached stock. */
function GrnView({ grn }: { grn: StockGrn }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PageHeader
        title={grn.grnNo ?? t('stock.grn.statuses.CANCELLED')}
        description={`${grn.supplier.name} · ${t('stock.grn.invoiceNo')} ${grn.invoiceNo} · ${formatDate(`${grn.invoiceDate}T00:00:00+05:30`)}`}
        actions={
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/stock/grns">{t('stock.grn.backToList')}</Link>
          </Button>
        }
      />
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <StatusBadge tone={invoiceTone[grn.status] ?? 'neutral'}>
          {t(`stock.grn.statuses.${grn.status}`)}
        </StatusBadge>
        {grn.finalizedAt && t('stock.grn.finalizedAt', { at: formatDateTime(grn.finalizedAt) })}
        {grn.cancelReason && t('stock.grn.cancelledBecause', { reason: grn.cancelReason })}
      </p>
      <Table aria-label={t('stock.grn.lines')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('stock.grn.item')}</TableHead>
            {COLS.map((c) => (
              <TableHead key={c} className={c === 'batchNo' || c === 'expiry' ? '' : 'text-right'}>
                {t(`stock.grn.cols.${c}`)}
              </TableHead>
            ))}
            <TableHead className="text-right">{t('stock.grn.cols.gst')}</TableHead>
            <TableHead className="text-right">{t('stock.grn.cols.amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {grn.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.itemName}</TableCell>
              <TableCell className="font-mono">{l.batchNo}</TableCell>
              <TableCell>{expiryText(l.expiry)}</TableCell>
              <TableCell className="text-right">{l.qty}</TableCell>
              <TableCell className="text-right">{l.freeQty}</TableCell>
              <TableCell className="text-right">
                <Money paise={l.rate} />
              </TableCell>
              <TableCell className="text-right">
                <Money paise={l.mrp} />
              </TableCell>
              <TableCell className="text-right">{bpText(l.gstRateBp)}</TableCell>
              <TableCell className="text-right">
                <Money paise={l.amount} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <dl className="ml-auto max-w-sm space-y-1">
        <TotalRow label={t('stock.grn.taxable')} paise={grn.taxable} />
        <TotalRow label={t('stock.grn.gst')} paise={grn.gst} />
        <TotalRow label={t('stock.grn.total')} paise={grn.total} strong />
      </dl>
    </div>
  );
}
