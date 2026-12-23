import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { useGetIpdAdmission } from '@/api/generated/ipd/ipd';
import type { IpdAdmissionDetail } from '@/api/generated/model';
import { useNursingVitalsChart } from '@/api/generated/nursing/nursing';
import { useGetPatient } from '@/api/generated/patients/patients';
import { ErrorState } from '@/components/hms/ErrorState';
import { PatientBanner } from '@/components/hms/PatientBanner';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermissions } from '@/auth/usePermission';
import { ADMISSION_TONE, elapsed, minutesSince } from '@/features/ipd/utils';
import { cn } from '@/lib/utils';
import { WardPharmacyTab } from '@/features/ip-pharmacy/WardPharmacyTab';
import { LabTab } from '@/features/lab/DoctorLab';
import { AssessmentTab } from './AssessmentTab';
import { DischargeSummaryTab } from './DischargeSummaryTab';
import { IoTab } from './IoTab';
import { IpNotesTab } from './IpNotesTab';
import { MarTab } from './MarTab';
import { NursingTab } from './NursingTab';
import { OrdersTab } from './OrdersTab';
import { VitalsTab } from './VitalsTab';
import { NEWS2_TONE } from './utils';

export type ChartTab =
  'mar' | 'vitals' | 'io' | 'nursing' | 'assessment' | 'orders' | 'lab' | 'notes' | 'summary' | 'pharmacy';
/** A tab shows with any one of its permissions. */
const TABS: { key: ChartTab; permission: string | string[] }[] = [
  { key: 'mar', permission: 'nursing.view' },
  { key: 'vitals', permission: 'nursing.view' },
  { key: 'io', permission: 'nursing.view' },
  { key: 'nursing', permission: 'nursing.view' },
  { key: 'assessment', permission: 'nursing.view' },
  { key: 'orders', permission: 'emr.view' },
  // W15: the stay's lab orders, results and reports
  { key: 'lab', permission: 'lab.view' },
  { key: 'notes', permission: 'emr.view' },
  { key: 'summary', permission: 'emr.view' },
  // W12: pharmacist queries (doctor) and issued medicines / returns (nurse)
  { key: 'pharmacy', permission: ['pharmacy.ip.view', 'emr.view'] },
];

/**
 * /ward/:admissionId: one inpatient's chart (M04 W6 / W7, M03 W5). The identity banner (allergies in red) and the
 * admission strip stay on top; below, tabs by permission: the nurse's MAR, vitals, I/O, notes / handover / tasks
 * and assessment, the doctor's orders, notes and discharge summary. A nurse lands on the MAR, a doctor on orders.
 */
export function ChartPage() {
  const { admissionId = '' } = useParams();
  const query = useGetIpdAdmission(admissionId);
  return query.isPending ? (
    <div className="space-y-3" aria-busy="true">
      <Skeleton className="h-28" />
      <Skeleton className="h-11" />
      <Skeleton className="h-64" />
    </div>
  ) : query.isError ? (
    <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  ) : (
    <Chart a={query.data} key={query.data.id} />
  );
}

function Chart({ a }: { a: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const [params, setParams] = useSearchParams();
  const patient = useGetPatient(a.patient.id);
  const vitals = useNursingVitalsChart(a.id, { query: { enabled: has('nursing.view') } });
  const tabs = TABS.filter((x) => [x.permission].flat().some((p) => has(p)));
  const fallback: ChartTab = has('nursing.mar.administer')
    ? 'mar'
    : has('emr.write')
      ? 'orders'
      : (tabs[0]?.key ?? 'mar');
  const asked = params.get('tab') as ChartTab | null;
  const tab = asked && tabs.some((x) => x.key === asked) ? asked : fallback;
  const live = a.status === 'ADMITTED' || a.status === 'DISCHARGE_ADVISED';
  const latest = vitals.data?.items.at(-1);

  return (
    <div className="space-y-4">
      <Link
        to="/ward"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('ward.chart.back')}
      </Link>
      {patient.data ? (
        <PatientBanner patient={patient.data} />
      ) : patient.isError ? (
        <ErrorState error={patient.error} onRetry={() => void patient.refetch()} />
      ) : (
        <Skeleton className="h-28" />
      )}
      <section
        aria-label={t('ward.chart.admission')}
        className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border bg-muted/30 px-4 py-2 text-sm"
      >
        <span>
          {t('ward.chart.ipNo')} <span className="font-mono font-semibold">{a.ipNo}</span>
        </span>
        <span>
          {t('ward.chart.bed')}{' '}
          <span className="font-semibold">{a.bed ? `${a.bed.code} · ${a.bed.ward.name}` : '—'}</span>
        </span>
        <span>
          {t('ward.chart.doctor')} <span className="font-semibold">{a.doctor.name}</span>
        </span>
        <span>{t('ward.chart.day', { time: elapsed(t, minutesSince(a.admittedAt)) })}</span>
        {latest?.news2 != null && latest.news2Risk && (
          <StatusBadge tone={NEWS2_TONE[latest.news2Risk] ?? 'neutral'}>
            {t('ward.news2', { score: latest.news2 })}
          </StatusBadge>
        )}
        {latest?.weightKg != null && <span>{t('ward.chart.weight', { kg: latest.weightKg })}</span>}
        <StatusBadge tone={ADMISSION_TONE[a.status] ?? 'neutral'}>
          {t(`ipd.admissionStatus.${a.status}`)}
        </StatusBadge>
      </section>
      <nav aria-label={t('ward.chart.tabs')} className="flex flex-wrap gap-1 overflow-x-auto border-b">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            aria-current={tab === x.key ? 'page' : undefined}
            onClick={() => setParams({ tab: x.key }, { replace: true })}
            className={cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              tab === x.key
                ? 'border-clinical text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t(`ward.tabs.${x.key}`)}
          </button>
        ))}
      </nav>
      {tab === 'mar' && <MarTab a={a} live={live} />}
      {tab === 'vitals' && <VitalsTab admissionId={a.id} live={live} />}
      {tab === 'io' && <IoTab admissionId={a.id} live={live} />}
      {tab === 'nursing' && <NursingTab admissionId={a.id} live={live} />}
      {tab === 'assessment' && <AssessmentTab admissionId={a.id} live={live} />}
      {tab === 'orders' && <OrdersTab admissionId={a.id} live={live} />}
      {tab === 'lab' && <LabTab admissionId={a.id} />}
      {tab === 'notes' && <IpNotesTab admissionId={a.id} live={live} />}
      {tab === 'summary' && <DischargeSummaryTab a={a} />}
      {tab === 'pharmacy' && <WardPharmacyTab admissionId={a.id} live={live} />}
    </div>
  );
}
