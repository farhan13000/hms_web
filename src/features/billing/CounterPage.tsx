import { useQueryClient } from '@tanstack/react-query';
import { CircleCheck, ExternalLink, UserRoundSearch } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useSearchParams } from 'react-router';
import {
  getGetBillingInvoiceQueryKey,
  useCreateBillingInvoice,
  useGetBillingInvoice,
  useGetCurrentBillingShift,
  useListBillingCharges,
  useListBillingInvoices,
} from '@/api/generated/billing/billing';
import type { BillingInvoice, BillingPayment } from '@/api/generated/model';
import { useGetPatient } from '@/api/generated/patients/patients';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { PatientBanner } from '@/components/hms/PatientBanner';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { PatientPicker } from '@/features/opd/PatientPicker';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { BillTotals } from './BillTotals';
import { DraftBill } from './DraftBill';
import { PaymentForm } from './PaymentForm';
import { PrintBillButton, PrintReceiptButton } from './PrintButtons';
import { ServicePicker } from './ServicePicker';
import { OpenShiftForm } from './ShiftForms';
import { invoiceTone, newKey } from './utils';

/**
 * /billing, the OP billing counter (spec W1): find the patient → their open charges become a draft bill → add
 * services, discounts → finalize → take payment → print the receipt. The URL keeps the patient or bill, so a reload
 * or a link from the bills list lands in the same place.
 */
export function CounterPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const patientId = params.get('patientId');
  const invoiceId = params.get('invoiceId');
  return (
    <div className="space-y-4">
      <Can permission="billing.collect">
        <ShiftNotice />
      </Can>
      {invoiceId ? (
        <InvoiceAtCounter key={invoiceId} id={invoiceId} onNext={() => setParams({})} />
      ) : patientId ? (
        <PatientStart
          key={patientId}
          patientId={patientId}
          onInvoice={(id) => setParams({ invoiceId: id }, { replace: true })}
          onNext={() => setParams({})}
        />
      ) : (
        <>
          <PageHeader title={t('billing.counter.title')} description={t('billing.counter.description')} />
          <div className="max-w-2xl">
            <PatientPicker onPick={(id) => setParams({ patientId: id })} />
          </div>
        </>
      )}
    </div>
  );
}

/** Payments need an open shift: say so at the top, with the opening form right there. */
export function ShiftNotice() {
  const { t } = useTranslation();
  const current = useGetCurrentBillingShift({ query: { staleTime: 30_000 } });
  if (!current.data || current.data.shift) return null;
  return (
    <div
      role="status"
      className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950"
    >
      <p className="font-medium">{t('billing.shift.needed')}</p>
      <OpenShiftForm />
    </div>
  );
}

/** A patient without a bill open yet: their open charges (all ticked) or a first service start a draft. */
function PatientStart({
  patientId,
  onInvoice,
  onNext,
}: {
  patientId: string;
  onInvoice: (id: string) => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const patient = useGetPatient(patientId, { query: { retry: false } });
  const drafts = useListBillingInvoices({ patientId, status: 'DRAFT', limit: 1 });
  const charges = useListBillingCharges({ patientId });
  const create = useCreateBillingInvoice();
  const canCreate = usePermission('billing.create');
  const [key] = useState(newKey); // one key for this screen: a double click makes one bill
  const [unticked, setUnticked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  if (patient.isLoading || drafts.isLoading || charges.isLoading) return <Skeleton className="h-64 w-full" />;
  const failed = patient.error ?? drafts.error ?? charges.error;
  if (failed || !patient.data) {
    return (
      <ErrorState
        error={failed}
        onRetry={() => void Promise.all([patient.refetch(), drafts.refetch(), charges.refetch()])}
      />
    );
  }
  const draft = drafts.data?.items[0];
  if (draft) return <Navigate to={`/billing?invoiceId=${draft.id}`} replace />;

  const open = charges.data?.items ?? [];
  const chosen = open.filter((c) => !unticked.includes(c.id));
  const start = async (services: { serviceId: string; qty: number }[]) => {
    setError(null);
    try {
      const inv = await create.mutateAsync({
        headers: { 'Idempotency-Key': key },
        data: { patientId, chargeIds: chosen.map((c) => c.id), services },
      });
      onInvoice(inv.id);
    } catch (e) {
      const code = problemOf(e)?.code;
      setError(
        code === 'CHARGE_NOT_OPEN'
          ? t('billing.counter.chargeTaken')
          : applyApiError({ setError: () => undefined }, e),
      );
      if (code === 'CHARGE_NOT_OPEN') void charges.refetch();
    }
  };

  return (
    <div className="space-y-4">
      <PatientBanner
        patient={patient.data}
        actions={
          <Button variant="outline" className="min-h-11" onClick={onNext}>
            <UserRoundSearch aria-hidden />
            {t('billing.counter.otherPatient')}
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>{t('billing.counter.openCharges')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {open.length === 0 ? (
            <p className="text-muted-foreground">{t('billing.counter.noCharges')}</p>
          ) : (
            <ul className="divide-y rounded-md border" aria-label={t('billing.counter.openCharges')}>
              {open.map((c) => (
                <li key={c.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
                  <Checkbox
                    id={`charge-${c.id}`}
                    checked={!unticked.includes(c.id)}
                    onCheckedChange={(v) =>
                      setUnticked((all) => (v === true ? all.filter((x) => x !== c.id) : [...all, c.id]))
                    }
                  />
                  <Label
                    htmlFor={`charge-${c.id}`}
                    className="flex flex-1 justify-between gap-3 text-base font-normal"
                  >
                    <span>
                      {c.description} {c.qty > 1 && `× ${c.qty}`}
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(c.createdAt)}
                      </span>
                    </span>
                    <Money paise={c.amount} />
                  </Label>
                </li>
              ))}
            </ul>
          )}
          {canCreate && (
            <>
              <Button
                className="min-h-12 text-base"
                autoFocus
                disabled={create.isPending || chosen.length === 0}
                onClick={() => void start([])}
              >
                {create.isPending
                  ? t('common.saving')
                  : t('billing.counter.makeBill', { count: chosen.length })}
              </Button>
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{t('billing.counter.orService')}</p>
                <ServicePicker
                  disabled={create.isPending}
                  onPick={(s) => void start([{ serviceId: s.id, qty: 1 }])}
                />
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** One bill at the counter: edit while draft, then pay and print. */
function InvoiceAtCounter({ id, onNext }: { id: string; onNext: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const invoice = useGetBillingInvoice(id, { query: { retry: false } });
  const [paid, setPaid] = useState<BillingPayment[]>([]);
  if (invoice.isLoading) return <Skeleton className="h-64 w-full" />;
  if (invoice.isError || !invoice.data) {
    return <ErrorState error={invoice.error} onRetry={() => void invoice.refetch()} />;
  }
  const inv = invoice.data;
  const update = (next?: BillingInvoice) => {
    if (next) queryClient.setQueryData(getGetBillingInvoiceQueryKey(id), next);
    else void invoice.refetch();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{inv.patient?.fullName}</h1>
          <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span className="font-mono text-foreground">{inv.patient?.uhid}</span>
            <StatusBadge tone={invoiceTone[inv.status] ?? 'neutral'}>
              {t(`billing.status.${inv.status}`)}
            </StatusBadge>
            {inv.invoiceNo && <span className="font-mono">{inv.invoiceNo}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="min-h-11">
            <Link to={`/billing/bills/${inv.id}`}>
              <ExternalLink aria-hidden />
              {t('billing.counter.details')}
            </Link>
          </Button>
          <Button variant="outline" className="min-h-11" onClick={onNext}>
            <UserRoundSearch aria-hidden />
            {t('billing.counter.next')}
          </Button>
        </div>
      </div>

      {inv.status === 'DRAFT' && <DraftBill invoice={inv} onChange={update} />}
      {inv.status === 'CANCELLED' && <EmptyState title={t('billing.counter.cancelled')} />}
      {inv.status === 'FINAL' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
          <Card>
            <CardHeader>
              <CardTitle>{inv.totals.due > 0 ? t('billing.pay.title') : t('billing.pay.done')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {paid.length > 0 && (
                <div role="status" className="space-y-2 rounded-md bg-emerald-50 p-3 text-emerald-900">
                  <p className="flex items-center gap-2 font-medium">
                    <CircleCheck className="size-5" aria-hidden />
                    {t('billing.pay.saved', { count: paid.length })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {paid.map((p, i) => (
                      <PrintReceiptButton key={p.id} payment={p} autoFocus={i === 0} />
                    ))}
                  </div>
                </div>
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
              {inv.payments.length > 0 && (
                <ul className="space-y-1 text-sm" aria-label={t('billing.detail.payments')}>
                  {inv.payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap justify-between gap-2">
                      <span>
                        <span className="font-mono">{p.receiptNo}</span> · {t(`billing.mode.${p.mode}`)}
                      </span>
                      <Money paise={p.amount} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <div className="space-y-3">
            <BillTotals totals={inv.totals} />
            <PrintBillButton invoice={inv} className="min-h-11 w-full" />
          </div>
        </div>
      )}
    </div>
  );
}
