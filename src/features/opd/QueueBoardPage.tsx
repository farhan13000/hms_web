import { Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import type { DoctorOption, OpdVisit } from '@/api/generated/model';
import { useGetOpdQueue } from '@/api/generated/opd/opd';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { useOpdDoctors } from './useOpdDoctors';
import { visitTone } from './utils';

/** How often the board refreshes itself (spec: reception board, about every 10 s). */
const REFRESH_MS = 10_000;

/** One small flag chip ("Senior", "Emergency"…) next to a token. */
export function FlagChips({ flags }: { flags: readonly string[] }) {
  const { t } = useTranslation();
  if (!flags.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <span key={f} className="rounded bg-amber-100 px-1.5 text-xs text-amber-900">
          {t(`opd.flags.${f}`)}
        </span>
      ))}
    </span>
  );
}

function ServingRow({ visit }: { visit: OpdVisit }) {
  const { t } = useTranslation();
  return (
    <li className="flex items-center gap-2 py-1">
      <span className="font-mono text-lg font-semibold">{visit.token}</span>
      <span className="min-w-0 flex-1 truncate">{visit.patient.fullName}</span>
      <StatusBadge tone={visitTone[visit.status] ?? 'neutral'}>
        {t(`opd.visitStatus.${visit.status}`)}
      </StatusBadge>
    </li>
  );
}

/** One doctor's column: now serving, then the waiting line in queue order. */
function DoctorColumn({ doctor }: { doctor: DoctorOption }) {
  const { t } = useTranslation();
  const queue = useGetOpdQueue(doctor.id, undefined, { query: { refetchInterval: REFRESH_MS } });
  return (
    <section aria-label={doctor.name} className="flex min-w-64 flex-col gap-2 rounded-lg border p-3">
      <header>
        <h2 className="font-semibold">{doctor.name}</h2>
        {queue.data && (
          <p className="text-xs text-muted-foreground">
            {t('opd.board.counts', {
              waiting: queue.data.counts.waiting,
              completed: queue.data.counts.completed,
              noShow: queue.data.counts.noShow,
            })}
          </p>
        )}
      </header>
      {queue.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : queue.data ? (
        <>
          <div>
            <h3 className="text-xs font-medium uppercase text-muted-foreground">
              {t('opd.board.nowServing')}
            </h3>
            {queue.data.nowServing.length ? (
              <ul>
                {queue.data.nowServing.map((v) => (
                  <ServingRow key={v.id} visit={v} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">—</p>
            )}
          </div>
          <div>
            <h3 className="text-xs font-medium uppercase text-muted-foreground">{t('opd.board.waiting')}</h3>
            {queue.data.waiting.length ? (
              <ol className="divide-y">
                {queue.data.waiting.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2 py-1">
                    <span className="w-6 text-right text-xs text-muted-foreground">{v.position}</span>
                    <span className="font-mono font-semibold">{v.token}</span>
                    <span className="min-w-0 flex-1 truncate text-sm">{v.patient.fullName}</span>
                    <FlagChips flags={v.priorityFlags} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">{t('opd.board.noneWaiting')}</p>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** /opd/board, the reception view of every doctor's queue today (one column per doctor). */
export function QueueBoardPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const departmentId = params.get('departmentId') ?? '';
  const { departments, doctors, loading } = useOpdDoctors(departmentId);
  return (
    <div className="space-y-4">
      <PageHeader title={t('opd.board.title')} description={t('opd.board.description')} />
      <Field className="max-w-xs">
        <FieldLabel htmlFor="board-department">{t('opd.department')}</FieldLabel>
        <NativeSelect
          id="board-department"
          value={departmentId}
          onChange={(e) =>
            setParams(e.target.value ? { departmentId: e.target.value } : {}, { replace: true })
          }
          emptyLabel={t('opd.allDepartments')}
          options={departments.map((d) => [d.id, d.name])}
        />
      </Field>
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : doctors.length ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {doctors.map((d) => (
            <DoctorColumn key={d.id} doctor={d} />
          ))}
        </div>
      ) : (
        <EmptyState icon={Users} title={t('opd.board.noDoctors')} />
      )}
    </div>
  );
}
