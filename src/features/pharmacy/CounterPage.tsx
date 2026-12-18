import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { CircleCheck, ExternalLink, ShoppingCart, Trash2, UserRoundSearch } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  useFieldArray,
  useForm,
  useWatch,
  type FieldError,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useGetBillingInvoice } from '@/api/generated/billing/billing';
import type { BillingPayment, CreatePharmacySaleRequest, StockItem } from '@/api/generated/model';
import { useGetPatient } from '@/api/generated/patients/patients';
import {
  getGetPharmacySaleQueryKey,
  useCreatePharmacySale,
  useGetPharmacySale,
} from '@/api/generated/pharmacy/pharmacy';
import { lookupStockItem } from '@/api/generated/stock/stock';
import { isNetworkError, problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { ShiftNotice } from '@/features/billing/CounterPage';
import { PaymentForm } from '@/features/billing/PaymentForm';
import { newKey } from '@/features/billing/utils';
import { PatientPicker } from '@/features/opd/PatientPicker';
import { todayIST } from '@/features/opd/utils';
import { invalidateStock } from '@/features/stock/cache';
import { ItemSearch } from '@/features/stock/ItemSearch';
import { daysUntil, expiryText, expiryTone, lineErrors } from '@/features/stock/utils';
import { errorText } from '@/lib/form-errors';
import { parseRupees } from '@/lib/rupees';
import { cn } from '@/lib/utils';
import {
  addDosage,
  DOSAGE_PATTERNS,
  DOSAGE_TIMES,
  needsPrescription,
  quoteRequest,
  scanInto,
  toCartLine,
  validQty,
  type CartLine,
} from './cart';
import { PrintSaleBillButton } from './SaleBill';
import { useCartQuote } from './useCartQuote';

/**
 * /pharmacy, the sale counter (spec W2 / W3): scan or search each medicine, the API picks the batch (FEFO) and works
 * out the bill; take payment and print the bill with the dosage line. The sold sale stays in the URL (?saleId=), so
 * a reload lands on its payment and print.
 */
export function PharmacyCounterPage() {
  const [params, setParams] = useSearchParams();
  const saleId = params.get('saleId');
  return (
    <div className="space-y-4">
      <Can permission="billing.collect">
        <ShiftNotice />
      </Can>
      {saleId ? (
        <SaleDone key={saleId} id={saleId} onNext={() => setParams({})} />
      ) : (
        <SaleForm onSold={(id) => setParams({ saleId: id })} />
      )}
    </div>
  );
}

const mobile = /^[6-9]\d{9}$/;
const HEADER_FIELDS = [
  'patientId',
  'customerName',
  'customerMobile',
  'prescriberName',
  'prescriberRegNo',
  'rxRef',
  'rxDate',
] as const;
type HeaderField = (typeof HEADER_FIELDS)[number];

type Values = {
  buyer: 'walkIn' | 'patient';
  patientId: string;
  customerName: string;
  customerMobile: string;
  prescriberName: string;
  prescriberRegNo: string;
  rxRef: string;
  rxDate: string;
  lines: CartLine[];
};

/** The form's rules. */
const schemaFor = (canDiscount: boolean) =>
  z
    .object({
      buyer: z.enum(['walkIn', 'patient']),
      patientId: z.string(),
      customerName: z.string(),
      customerMobile: z.string(),
      prescriberName: z.string(),
      prescriberRegNo: z.string(),
      rxRef: z.string(),
      rxDate: z.string(),
      lines: z.array(
        z.object({
          itemId: z.string(),
          itemName: z.string(),
          schedule: z.enum(['NONE', 'H', 'H1', 'X', 'NDPS']),
          unit: z.string(),
          qty: z.string(),
          rate: z.string(),
          dosage: z.string().max(200, 'masters.errors.tooLong'),
        }),
      ),
    })
    .superRefine((v, ctx) => {
      const issue = (path: (string | number)[], message: string) =>
        ctx.addIssue({ code: 'custom', path, message });
      if (v.buyer === 'walkIn') {
        if (v.customerName.trim().length < 2) issue(['customerName'], 'pharmacy.errors.customerName');
        if (v.customerMobile.trim() && !mobile.test(v.customerMobile.trim())) {
          issue(['customerMobile'], 'stock.errors.mobile');
        }
      } else if (!v.patientId) issue(['patientId'], 'pharmacy.errors.patient');
      if (needsPrescription(v.lines)) {
        if (v.prescriberName.trim().length < 2) issue(['prescriberName'], 'pharmacy.errors.prescriber');
        if (!v.prescriberRegNo.trim()) issue(['prescriberRegNo'], 'pharmacy.errors.regNo');
        if (!v.rxRef.trim()) issue(['rxRef'], 'pharmacy.errors.rxRef');
      }
      if (v.lines.length === 0) issue(['lines'], 'pharmacy.errors.noLines');
      v.lines.forEach((l, i) => {
        if (!validQty(l.qty)) issue(['lines', i, 'qty'], 'pharmacy.errors.qty');
        if (canDiscount && l.rate.trim() && parseRupees(l.rate) === null) {
          issue(['lines', i, 'rate'], 'masters.errors.rupees');
        }
      });
    });

const blankValues: Values = {
  buyer: 'walkIn',
  patientId: '',
  customerName: '',
  customerMobile: '',
  prescriberName: '',
  prescriberRegNo: '',
  rxRef: '',
  rxDate: '',
  lines: [],
};

function SaleForm({ onSold }: { onSold: (saleId: string) => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canDiscount = usePermission('pharmacy.discount');
  const create = useCreatePharmacySale();
  const [key] = useState(newKey); // one key for this sale: a double click or a retry sells once
  const [formError, setFormError] = useState<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schemaFor(canDiscount)),
    defaultValues: blankValues,
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const cart = useWatch({ control: form.control, name: 'lines' });
  const buyer = useWatch({ control: form.control, name: 'buyer' });
  const patientId = useWatch({ control: form.control, name: 'patientId' });
  const { errors, isSubmitting } = form.formState;

  const { quote, error: quoteError, pending } = useCartQuote(quoteRequest(cart, canDiscount));
  const needsRx = needsPrescription(cart);
  const quoteProblem = problemOf(quoteError);
  const quoteLineErrors = lineErrors(quoteProblem);

  const addItem = (item: StockItem) => {
    const hit = scanInto(form.getValues('lines'), item.id);
    if (hit) form.setValue(`lines.${hit.index}.qty`, hit.qty, { shouldDirty: true });
    else lines.append(toCartLine(item), { shouldFocus: false });
    form.clearErrors('lines');
    setFormError(null);
    scanRef.current?.focus();
  };
  /** A scanned barcode (or a typed item code): exactly that item, or false to fall back to the search list. */
  const lookup = async (code: string) => {
    try {
      const found = await lookupStockItem({ code });
      addItem(found.item);
      return true;
    } catch {
      return false;
    }
  };

  const showError = (error: unknown) => {
    const problem = problemOf(error);
    let placed = false;
    for (const [k, fields] of Object.entries(lineErrors(problem))) {
      for (const [field, message] of Object.entries(fields)) {
        const i = Number(k);
        if (i >= 0 && (field === 'qty' || field === 'rate' || field === 'dosage')) {
          form.setError(`lines.${i}.${field}`, { message });
          placed = true;
        } else if ((HEADER_FIELDS as readonly string[]).includes(field)) {
          form.setError(field as HeaderField, { message });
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

  const sell = form.handleSubmit(async (v) => {
    setFormError(null);
    if (!quote || quoteError) {
      setFormError(t(pending ? 'pharmacy.errors.wait' : 'pharmacy.errors.fixCart'));
      return;
    }
    const data: CreatePharmacySaleRequest = {
      ...(v.buyer === 'patient'
        ? { patientId: v.patientId }
        : {
            customerName: v.customerName.trim(),
            ...(v.customerMobile.trim() ? { customerMobile: v.customerMobile.trim() } : {}),
          }),
      ...(needsRx
        ? {
            prescriberName: v.prescriberName.trim(),
            prescriberRegNo: v.prescriberRegNo.trim(),
            rxRef: v.rxRef.trim(),
            ...(v.rxDate ? { rxDate: v.rxDate } : {}),
          }
        : {}),
      lines: v.lines.map((l) => ({
        itemId: l.itemId,
        qty: Number(l.qty),
        ...(canDiscount && l.rate.trim() ? { rate: parseRupees(l.rate)! } : {}),
        ...(l.dosage.trim() ? { dosage: l.dosage.trim() } : {}),
      })),
    };
    try {
      const sale = await create.mutateAsync({ headers: { 'Idempotency-Key': key }, data });
      queryClient.setQueryData(getGetPharmacySaleQueryKey(sale.id), sale);
      await invalidateStock(queryClient);
      onSold(sale.id);
    } catch (error) {
      showError(error);
    }
  });

  // F2 sells from anywhere on the counter (the scan box keeps Enter for scanning)
  const sellRef = useRef(sell);
  useEffect(() => {
    sellRef.current = sell;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        void sellRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const today = todayIST();
  const lineError = (i: number, f: 'qty' | 'rate' | 'dosage') =>
    (errors.lines?.[i] as Partial<Record<string, FieldError>> | undefined)?.[f];
  const linesMessage = errors.lines?.message ?? errors.lines?.root?.message;

  return (
    <form noValidate onSubmit={(e) => void sell(e)} className="space-y-4">
      <PageHeader title={t('pharmacy.counter.title')} description={t('pharmacy.counter.description')} />
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-3">
          <ItemSearch
            ref={scanRef}
            autoFocus
            label={t('pharmacy.counter.scan')}
            placeholder={t('pharmacy.counter.scanPlaceholder')}
            onPick={addItem}
            onSubmitText={lookup}
          />
          {lines.fields.length === 0 ? (
            <EmptyState
              icon={ShoppingCart}
              title={t('pharmacy.counter.empty')}
              description={t('pharmacy.counter.emptyText')}
            />
          ) : (
            <ol className="divide-y rounded-md border" aria-label={t('pharmacy.counter.cart')}>
              {lines.fields.map((f, i) => {
                const l = cart[i] ?? f;
                const picks = quote?.lines.filter((q) => q.lineIndex === i) ?? [];
                const amount = picks.reduce((sum, p) => sum + p.amount, 0);
                const apiErrors = Object.values(quoteLineErrors[i] ?? {});
                return (
                  <li key={f.id} className="space-y-2 p-3" data-testid={`cart-line-${i}`}>
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="min-w-48 flex-1">
                        <p className="font-medium">
                          {i + 1}. {l.itemName}
                          {l.schedule !== 'NONE' && (
                            <span className="ml-2 rounded bg-pharmacy/10 px-1.5 text-xs font-semibold text-pharmacy">
                              {t(`stock.schedule.${l.schedule}`)}
                            </span>
                          )}
                        </p>
                        <ul className="text-sm text-muted-foreground">
                          {picks.map((p) => {
                            const tone = expiryTone(daysUntil(p.expiry, today));
                            const exp = `${t('pharmacy.counter.exp')} ${expiryText(p.expiry)}`;
                            return (
                              <li key={p.batchId} className="flex flex-wrap items-center gap-x-2">
                                <span className="font-mono">{p.batchNo}</span>
                                {tone === 'neutral' ? (
                                  <span>{exp}</span>
                                ) : (
                                  <StatusBadge tone={tone}>{exp}</StatusBadge>
                                )}
                                <span>
                                  MRP <Money paise={p.mrp} />
                                </span>
                                {picks.length > 1 && <span>× {p.qty}</span>}
                              </li>
                            );
                          })}
                        </ul>
                        {apiErrors.map((m) => (
                          <p key={m} role="alert" className="text-sm text-destructive">
                            {m}
                          </p>
                        ))}
                      </div>
                      <FormField
                        id={`line-qty-${i}`}
                        label={t('pharmacy.counter.qty')}
                        error={lineError(i, 'qty')}
                      >
                        <Input
                          id={`line-qty-${i}`}
                          inputMode="numeric"
                          className="h-11 w-20 text-right"
                          aria-invalid={!!lineError(i, 'qty') || !!quoteLineErrors[i]?.qty}
                          {...form.register(`lines.${i}.qty`)}
                        />
                      </FormField>
                      {canDiscount && (
                        <FormField
                          id={`line-rate-${i}`}
                          label={t('pharmacy.counter.rate')}
                          error={lineError(i, 'rate')}
                        >
                          <Input
                            id={`line-rate-${i}`}
                            inputMode="decimal"
                            placeholder={t('pharmacy.counter.atMrp')}
                            className="h-11 w-24 text-right"
                            aria-invalid={!!lineError(i, 'rate') || !!quoteLineErrors[i]?.rate}
                            {...form.register(`lines.${i}.rate`)}
                          />
                        </FormField>
                      )}
                      <div className="min-w-24 pt-7 text-right font-medium" data-testid={`line-amount-${i}`}>
                        {picks.length > 0 && <Money paise={amount} />}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-lg"
                        className="mt-5"
                        aria-label={t('pharmacy.counter.remove', { name: l.itemName })}
                        onClick={() => {
                          lines.remove(i);
                          scanRef.current?.focus();
                        }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                    <DosageField
                      index={i}
                      value={l.dosage}
                      error={lineError(i, 'dosage')}
                      onChange={(text) => form.setValue(`lines.${i}.dosage`, text, { shouldDirty: true })}
                      field={form.register(`lines.${i}.dosage`)}
                    />
                  </li>
                );
              })}
            </ol>
          )}
          {linesMessage && (
            <p role="alert" className="text-sm text-destructive">
              {errorText(linesMessage)}
            </p>
          )}
          {quoteProblem && Object.keys(quoteLineErrors).length === 0 && (
            <p role="alert" className="text-sm text-destructive">
              {quoteProblem.detail}
            </p>
          )}
          {quoteError !== undefined && !quoteProblem && (
            <p role="alert" className="text-sm text-destructive">
              {isNetworkError(quoteError) ? t('errors.network') : t('errors.generic')}
            </p>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t('pharmacy.counter.buyer')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2" role="radiogroup" aria-label={t('pharmacy.counter.buyer')}>
                {(['walkIn', 'patient'] as const).map((b) => (
                  <Button
                    key={b}
                    type="button"
                    role="radio"
                    aria-checked={buyer === b}
                    variant={buyer === b ? 'default' : 'outline'}
                    className="min-h-11 flex-1"
                    onClick={() => form.setValue('buyer', b)}
                  >
                    {t(`pharmacy.counter.buyers.${b}`)}
                  </Button>
                ))}
              </div>
              {buyer === 'walkIn' ? (
                <>
                  <FormField
                    id="sale-customerName"
                    label={t('pharmacy.counter.customerName')}
                    error={errors.customerName}
                  >
                    <Input
                      id="sale-customerName"
                      className="h-11"
                      autoComplete="off"
                      aria-invalid={!!errors.customerName}
                      {...form.register('customerName')}
                    />
                  </FormField>
                  <FormField
                    id="sale-customerMobile"
                    label={t('pharmacy.counter.customerMobile')}
                    error={errors.customerMobile}
                  >
                    <Input
                      id="sale-customerMobile"
                      className="h-11"
                      inputMode="tel"
                      autoComplete="off"
                      aria-invalid={!!errors.customerMobile}
                      {...form.register('customerMobile')}
                    />
                  </FormField>
                </>
              ) : patientId ? (
                <ChosenPatient id={patientId} onChange={() => form.setValue('patientId', '')} />
              ) : (
                <>
                  <PatientPicker onPick={(id) => form.setValue('patientId', id, { shouldValidate: true })} />
                  {errors.patientId && (
                    <p role="alert" className="text-sm text-destructive">
                      {errorText(errors.patientId.message)}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {needsRx && (
            <Card className="border-pharmacy/40">
              <CardHeader>
                <CardTitle>{t('pharmacy.counter.rx')}</CardTitle>
                <p className="text-sm text-muted-foreground">{t('pharmacy.counter.rxText')}</p>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                {(['prescriberName', 'prescriberRegNo', 'rxRef'] as const).map((f) => (
                  <FormField key={f} id={`sale-${f}`} label={t(`pharmacy.counter.${f}`)} error={errors[f]}>
                    <Input
                      id={`sale-${f}`}
                      className="h-11"
                      autoComplete="off"
                      aria-invalid={!!errors[f]}
                      {...form.register(f)}
                    />
                  </FormField>
                ))}
                <FormField id="sale-rxDate" label={t('pharmacy.counter.rxDate')} error={errors.rxDate}>
                  <Input
                    id="sale-rxDate"
                    type="date"
                    max={today}
                    className="h-11"
                    {...form.register('rxDate')}
                  />
                </FormField>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{t('pharmacy.counter.totals')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {quote && !quoteError && lines.fields.length > 0 ? (
                <dl className="space-y-1" aria-busy={pending}>
                  <TotalRow label={t('pharmacy.bill.taxable')} paise={quote.totals.taxable} />
                  <TotalRow label={t('pharmacy.bill.gst')} paise={quote.totals.gst} />
                  {quote.totals.roundOff !== 0 && (
                    <TotalRow label={t('pharmacy.bill.roundOff')} paise={quote.totals.roundOff} />
                  )}
                  <TotalRow label={t('pharmacy.bill.net')} paise={quote.totals.net} strong />
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {pending ? t('common.loading') : t('pharmacy.counter.noTotals')}
                </p>
              )}
              <Button
                type="submit"
                className="min-h-12 w-full bg-pharmacy text-base hover:bg-pharmacy/90"
                disabled={isSubmitting || lines.fields.length === 0}
              >
                {isSubmitting ? t('common.saving') : t('pharmacy.counter.sell')}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}

function TotalRow({ label, paise, strong }: { label: string; paise: number; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'text-xl font-semibold')}>
      <dt>{label}</dt>
      <dd>
        <Money paise={paise} />
      </dd>
    </div>
  );
}

function ChosenPatient({ id, onChange }: { id: string; onChange: () => void }) {
  const { t } = useTranslation();
  const patient = useGetPatient(id, { query: { retry: false } });
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
      <div>
        <p className="font-medium">{patient.data?.fullName ?? t('common.loading')}</p>
        <p className="font-mono text-sm text-muted-foreground">{patient.data?.uhid}</p>
      </div>
      <Button type="button" variant="outline" className="min-h-11" onClick={onChange}>
        <UserRoundSearch aria-hidden />
        {t('pharmacy.counter.otherPatient')}
      </Button>
    </div>
  );
}

/** Dosage text with one-tap words (the printed bill carries it under the medicine). */
function DosageField({
  index,
  value,
  error,
  onChange,
  field,
}: {
  index: number;
  value: string;
  error?: FieldError;
  onChange: (text: string) => void;
  field: UseFormRegisterReturn;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={`line-dosage-${index}`} className="text-sm text-muted-foreground">
        {t('pharmacy.counter.dosage')}
      </label>
      <Input
        id={`line-dosage-${index}`}
        className="h-10 min-w-48 flex-1"
        lang="hi"
        autoComplete="off"
        aria-invalid={!!error}
        {...field}
      />
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('pharmacy.counter.dosageWords')}>
        {[...DOSAGE_PATTERNS, ...DOSAGE_TIMES].map((w) => (
          <Button
            key={w}
            type="button"
            variant="outline"
            size="sm"
            tabIndex={-1}
            className="min-h-9"
            onClick={() => onChange(addDosage(value, w))}
          >
            {w}
          </Button>
        ))}
      </div>
      {error && <p className="w-full text-xs text-destructive">{errorText(error.message)}</p>}
    </div>
  );
}

/** After the sale: take payment (the pharmacist's cashier shift), print the bill, next customer. */
function SaleDone({ id, onNext }: { id: string; onNext: () => void }) {
  const { t } = useTranslation();
  const sale = useGetPharmacySale(id, { query: { retry: false } });
  const invoice = useGetBillingInvoice(sale.data?.invoiceId ?? '', { query: { enabled: !!sale.data } });
  const [paid, setPaid] = useState<BillingPayment[]>([]);
  if (sale.isLoading || (sale.data && invoice.isLoading)) return <Skeleton className="h-64 w-full" />;
  if (sale.isError || !sale.data)
    return <ErrorState error={sale.error} onRetry={() => void sale.refetch()} />;
  if (invoice.isError || !invoice.data) {
    return <ErrorState error={invoice.error} onRetry={() => void invoice.refetch()} />;
  }
  const s = sale.data;
  const inv = invoice.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <CircleCheck className="size-6 text-emerald-600" aria-hidden />
            {t('pharmacy.done.title', { no: s.invoiceNo })}
          </h1>
          <p className="text-muted-foreground">
            {s.patient ? `${s.patient.fullName} · ${s.patient.uhid}` : s.customer?.name} ·{' '}
            {t('pharmacy.done.items', { count: s.lines.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="min-h-11">
            <Link to={`/pharmacy/sales/${s.id}`}>
              <ExternalLink aria-hidden />
              {t('pharmacy.done.details')}
            </Link>
          </Button>
          <Button variant="outline" className="min-h-11" onClick={onNext}>
            <ShoppingCart aria-hidden />
            {t('pharmacy.done.next')}
          </Button>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>{inv.totals.due > 0 ? t('billing.pay.title') : t('billing.pay.done')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {paid.length > 0 && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-md bg-emerald-50 p-3 font-medium text-emerald-900"
              >
                <CircleCheck className="size-5" aria-hidden />
                {t('billing.pay.saved', { count: paid.length })}
              </p>
            )}
            {inv.totals.due > 0 && (
              <Can permission="billing.collect" fallback={<p>{t('billing.pay.noPermission')}</p>}>
                <PaymentForm
                  key={`${inv.totals.due}`}
                  invoiceId={inv.id}
                  due={inv.totals.due}
                  onPaid={(payments) => {
                    setPaid(payments);
                    void invoice.refetch();
                  }}
                />
              </Can>
            )}
          </CardContent>
        </Card>
        <div className="space-y-3">
          <dl className="space-y-1 rounded-md border p-4">
            <TotalRow label={t('pharmacy.bill.gst')} paise={inv.totals.gst} />
            <TotalRow label={t('pharmacy.bill.net')} paise={inv.totals.net} strong />
            <TotalRow label={t('pharmacy.bill.paid')} paise={inv.totals.paid} />
          </dl>
          <div className="grid gap-2">
            <PrintSaleBillButton sale={s} paper="80mm" autoFocus={inv.totals.due === 0} />
            <PrintSaleBillButton sale={s} paper="a5" />
          </div>
        </div>
      </div>
    </div>
  );
}
