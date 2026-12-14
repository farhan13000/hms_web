import { BookLock, Printer } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useReactToPrint } from 'react-to-print';
import { useGetHospitalProfile } from '@/api/generated/masters-hospital/masters-hospital';
import type { PharmacyH1Entry } from '@/api/generated/model';
import { useListPharmacyH1Register } from '@/api/generated/pharmacy/pharmacy';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { addDays, showDate, todayIST } from '@/features/opd/utils';
import { formatDateTime } from '@/lib/format';

/**
 * /pharmacy/h1-register (spec W8): every Schedule H1 unit out and back in, with the prescriber and the running
 * balance. The register is append-only in the API; this page reads it and prints it (A4 landscape) for the drug
 * inspector.
 */
export function H1RegisterPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const today = todayIST();
  const from = params.get('from') ?? addDays(today, -30);
  const to = params.get('to') ?? today;
  const badRange = from > to;
  const register = useListPharmacyH1Register({ from, to, limit: 1000 }, { query: { enabled: !badRange } });
  const hospital = useGetHospitalProfile({ query: { staleTime: 5 * 60_000, retry: false } });
  const contentRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef,
    pageStyle: '@page { size: A4 landscape; margin: 10mm; }',
    documentTitle: `H1 register ${from} to ${to}`,
  });
  const set = (name: 'from' | 'to', value: string) => {
    const next = new URLSearchParams(params);
    next.set(name, value);
    setParams(next, { replace: true });
  };
  const items = register.data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('pharmacy.h1.title')}
        description={t('pharmacy.h1.description')}
        actions={
          <Button
            className="min-h-11"
            variant="outline"
            disabled={items.length === 0}
            onClick={() => print()}
          >
            <Printer aria-hidden />
            {t('pharmacy.h1.print')}
          </Button>
        }
      />
      <div className="grid max-w-xl gap-3 sm:grid-cols-2">
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor="h1-from">{t('billing.list.from')}</FieldLabel>
          <Input
            id="h1-from"
            type="date"
            className="h-11"
            value={from}
            onChange={(e) => set('from', e.target.value)}
          />
        </Field>
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor="h1-to">{t('billing.list.to')}</FieldLabel>
          <Input
            id="h1-to"
            type="date"
            className="h-11"
            value={to}
            onChange={(e) => set('to', e.target.value)}
          />
        </Field>
      </div>
      {badRange ? (
        <p role="alert" className="text-sm text-destructive">
          {t('billing.list.badRange')}
        </p>
      ) : register.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : register.isError ? (
        <ErrorState error={register.error} onRetry={() => void register.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={BookLock} title={t('pharmacy.h1.none')} />
      ) : (
        <div className="overflow-x-auto">
          <RegisterTable entries={items} />
        </div>
      )}
      <div className="hidden">
        <div ref={contentRef} className="space-y-2 text-[10px] text-black">
          <p className="text-center text-sm font-bold">{hospital.data?.name ?? t('app.fullName')}</p>
          {hospital.data?.address && <p className="text-center">{hospital.data.address}</p>}
          <p className="text-center font-semibold uppercase">
            {t('pharmacy.h1.printTitle', { from: showDate(from), to: showDate(to) })}
          </p>
          <RegisterTable entries={items} print />
        </div>
      </div>
    </div>
  );
}

function RegisterTable({ entries, print }: { entries: PharmacyH1Entry[]; print?: boolean }) {
  const { t } = useTranslation();
  const cell = print ? 'border border-black px-1 py-0.5 align-top' : 'border-b px-2 py-2 align-top';
  const head = print
    ? 'border border-black px-1 py-0.5 text-left'
    : 'border-b bg-muted/50 px-2 py-2 text-left';
  return (
    <table className="w-full text-sm" aria-label={print ? undefined : t('pharmacy.h1.title')}>
      <thead>
        <tr>
          {(
            ['when', 'drug', 'batch', 'patient', 'prescriber', 'rx', 'out', 'in', 'balance', 'bill'] as const
          ).map((c) => (
            <th key={c} className={head}>
              {t(`pharmacy.h1.cols.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <td className={`${cell} whitespace-nowrap`}>{formatDateTime(e.at)}</td>
            <td className={cell}>{e.item.name}</td>
            <td className={`${cell} font-mono`}>{e.batchNo}</td>
            <td className={cell}>{e.patientName}</td>
            <td className={cell}>
              {e.prescriberName}
              <span className="block text-xs">{e.prescriberRegNo}</span>
            </td>
            <td className={cell}>{e.rxRef}</td>
            <td className={`${cell} text-right`}>{e.qtyOut || ''}</td>
            <td className={`${cell} text-right`}>{e.qtyIn || ''}</td>
            <td className={`${cell} text-right font-semibold`}>{e.balance}</td>
            <td className={`${cell} font-mono`}>{e.invoiceNo}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
