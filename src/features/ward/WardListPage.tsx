import { AlertTriangle, BedDouble, ClipboardList, HeartPulse, Pill } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListIpdWards } from '@/api/generated/ipd/ipd';
import type { NursingWardPatient } from '@/api/generated/model';
import { useNursingWardOverview } from '@/api/generated/nursing/nursing';
import { useGetMyOpdDoctor } from '@/api/generated/opd/opd';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { NEWS2_TONE, WARD_POLL_MS } from './utils';

const WARD_KEY = 'hms.ward';

/**
 * /ward: the nurse station board (M03 W4 / W5), also the doctor's round list. One ward (remembered on this
 * device) or "my patients" for a doctor; each card shows NEWS2, vitals and doses due, open tasks and fall / pressure
 * risk, and opens the inpatient chart. Refreshes every 30 s.
 */
export function WardListPage() {
  const { t } = useTranslation();
  const id = useId();
  const [wardId, setWardId] = useState(() => localStorage.getItem(WARD_KEY) ?? '');
  const [mine, setMine] = useState(false);
  const wards = useListIpdWards({ includeInactive: 'false' });
  const me = useGetMyOpdDoctor({ query: { retry: false, staleTime: Infinity } });
  const doctorId = mine ? me.data?.id : undefined;
  const query = useNursingWardOverview(
    { ...(wardId ? { wardId } : {}), ...(doctorId ? { doctorId } : {}) },
    { query: { refetchInterval: WARD_POLL_MS } },
  );

  const pickWard = (next: string) => {
    setWardId(next);
    if (next) localStorage.setItem(WARD_KEY, next);
    else localStorage.removeItem(WARD_KEY);
  };

  return (
    <>
      <PageHeader title={t('ward.list.title')} description={t('ward.list.description')} />
      <div className="flex flex-wrap items-end gap-3 pb-4">
        <Field className="w-full sm:w-72">
          <FieldLabel htmlFor={`${id}-ward`}>{t('ward.list.ward')}</FieldLabel>
          <NativeSelect
            id={`${id}-ward`}
            value={wardId}
            emptyLabel={t('ward.list.allWards')}
            onChange={(e) => pickWard(e.target.value)}
            options={(wards.data?.items ?? []).map((w) => [w.id, `${w.code} · ${w.name}`])}
          />
        </Field>
        {me.data && (
          <div role="group" aria-label={t('ward.list.whose')} className="flex rounded-md border p-1">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={mine === v}
                onClick={() => setMine(v)}
                className={cn(
                  'min-h-11 rounded px-4 text-sm font-medium',
                  mine === v ? 'bg-clinical text-white' : 'hover:bg-muted',
                )}
              >
                {v ? t('ward.list.mine') : t('ward.list.everyone')}
              </button>
            ))}
          </div>
        )}
        {query.data && (
          <p className="ml-auto text-sm text-muted-foreground">
            {t('ward.list.asOf', { time: formatTime(query.data.asOf) })}
          </p>
        )}
      </div>
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={BedDouble} title={t('ward.list.empty')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('ward.list.patients')}>
          {query.data.items.map((p) => (
            <WardCard key={p.admissionId} p={p} />
          ))}
        </ul>
      )}
    </>
  );
}

function WardCard({ p }: { p: NursingWardPatient }) {
  const { t } = useTranslation();
  const high = p.news2Risk === 'HIGH';
  return (
    <li>
      <Link
        to={`/ward/${p.admissionId}`}
        className={cn(
          'flex h-full flex-col gap-2 rounded-lg border border-l-4 bg-background p-4 hover:bg-muted/40 focus-visible:ring-2',
          high
            ? 'border-l-red-600'
            : p.status === 'DISCHARGE_ADVISED'
              ? 'border-l-amber-500'
              : 'border-l-clinical',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-lg font-semibold">{p.bed?.code ?? '—'}</p>
            <p className="truncate font-medium">{p.patient.fullName}</p>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{p.ipNo}</span>
              {p.patient.ageYears !== null && ` · ${p.patient.ageYears} ${t('ward.list.years')}`}
              {` · ${p.patient.gender}`}
            </p>
          </div>
          {p.news2 !== null && p.news2Risk ? (
            <StatusBadge tone={NEWS2_TONE[p.news2Risk] ?? 'neutral'}>
              {t('ward.news2', { score: p.news2 })}
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{t('ward.news2None')}</StatusBadge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{p.doctor.name}</p>
        <div className="mt-auto flex flex-wrap gap-2 text-sm">
          {p.status === 'DISCHARGE_ADVISED' && (
            <StatusBadge tone="warning">{t('ward.list.dischargeAdvised')}</StatusBadge>
          )}
          <span
            className={cn('inline-flex items-center gap-1', p.vitalsOverdue && 'font-semibold text-red-700')}
          >
            <HeartPulse className="size-4" aria-hidden />
            {p.vitalsOverdue
              ? t('ward.list.vitalsOverdue')
              : p.vitalsDueAt
                ? t('ward.list.vitalsDue', { time: formatTime(p.vitalsDueAt) })
                : t('ward.list.vitalsNone')}
          </span>
          {(p.dosesDueNow > 0 || p.dosesOverdue > 0) && (
            <span
              className={cn(
                'inline-flex items-center gap-1',
                p.dosesOverdue > 0 ? 'font-semibold text-red-700' : 'text-amber-800',
              )}
            >
              <Pill className="size-4" aria-hidden />
              {p.dosesOverdue > 0
                ? t('ward.list.dosesOverdue', { count: p.dosesOverdue })
                : t('ward.list.dosesDue', { count: p.dosesDueNow })}
            </span>
          )}
          {p.openTasks > 0 && (
            <span className="inline-flex items-center gap-1">
              <ClipboardList className="size-4" aria-hidden />
              {t('ward.list.tasks', { count: p.openTasks })}
            </span>
          )}
          {(p.fallRisk === 'HIGH' || p.pressureRisk === 'HIGH' || p.pressureRisk === 'SEVERE') && (
            <span className="inline-flex items-center gap-1 text-amber-800">
              <AlertTriangle className="size-4" aria-hidden />
              {[
                p.fallRisk === 'HIGH' && t('ward.list.fallRisk'),
                (p.pressureRisk === 'HIGH' || p.pressureRisk === 'SEVERE') && t('ward.list.pressureRisk'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}
