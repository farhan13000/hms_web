import { BellRing, CheckCircle2, ClipboardPen, Stethoscope, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import type { OpdVisit } from '@/api/generated/model';
import {
  useCallNextOpdPatient,
  useCompleteOpdConsult,
  useGetMyOpdDoctor,
  useGetOpdQueue,
  useMarkOpdNoShow,
  useStartOpdConsult,
} from '@/api/generated/opd/opd';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { DoctorPicker } from './DoctorPicker';
import { FlagChips } from './QueueBoardPage';
import { opdError, visitTone } from './utils';

/** The doctor's own screen refreshes faster than the board (spec: about every 5 s). */
const REFRESH_MS = 5_000;

/** The patient being served: call → start → complete, or no-show when they don't come. */
function ServingCard({ visit, onChanged }: { visit: OpdVisit; onChanged: () => void }) {
  const { t } = useTranslation();
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const start = useStartOpdConsult();
  const complete = useCompleteOpdConsult();
  const noShow = useMarkOpdNoShow();
  const navigate = useNavigate();
  const canConsult = usePermission('opd.consult');
  const busy = start.isPending || complete.isPending || noShow.isPending;
  // a called patient is started first, so the consultation clock (startedAt) is right
  const openConsult = () => {
    const go = () => void navigate(`/opd/consult/${visit.id}`);
    if (visit.status === 'CALLED' && canConsult) {
      start.mutate({ id: visit.id }, { onSuccess: go, onError: (err) => toast.error(opdError(t, err)) });
    } else go();
  };
  const run = (m: typeof start, done: string) =>
    m.mutate(
      { id: visit.id },
      {
        onSuccess: () => {
          toast.success(done);
          setConfirmNoShow(false);
          onChanged();
        },
        onError: (err) => toast.error(opdError(t, err)),
      },
    );
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-lg border-2 border-primary/40 bg-primary/5 p-4">
      <span className="font-mono text-4xl font-bold" data-testid="serving-token">
        {visit.token}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-lg font-medium">{visit.patient.fullName}</p>
        <p className="font-mono text-sm text-muted-foreground">{visit.patient.uhid}</p>
        <FlagChips flags={visit.priorityFlags} />
      </div>
      <StatusBadge tone={visitTone[visit.status] ?? 'neutral'}>
        {t(`opd.visitStatus.${visit.status}`)}
      </StatusBadge>
      <div className="flex flex-wrap gap-2">
        {(visit.status === 'CALLED' || visit.status === 'IN_CONSULT') && (
          <Can permission="emr.view">
            <Button className="min-h-11" disabled={busy} onClick={openConsult}>
              <ClipboardPen aria-hidden />
              {t('opd.queue.openConsult')}
            </Button>
          </Can>
        )}
        {visit.status === 'CALLED' && (
          <Can permission="opd.consult">
            <Button className="min-h-11" disabled={busy} onClick={() => run(start, t('opd.queue.started'))}>
              <Stethoscope aria-hidden />
              {t('opd.queue.start')}
            </Button>
          </Can>
        )}
        {visit.status === 'IN_CONSULT' && (
          <Can permission="opd.consult">
            <Button
              className="min-h-11"
              disabled={busy}
              onClick={() => run(complete, t('opd.queue.completed'))}
            >
              <CheckCircle2 aria-hidden />
              {t('opd.queue.complete')}
            </Button>
          </Can>
        )}
        {visit.status === 'CALLED' && (
          <Button
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => setConfirmNoShow(true)}
          >
            <UserX aria-hidden />
            {t('opd.queue.noShow')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirmNoShow}
        onOpenChange={setConfirmNoShow}
        title={t('opd.queue.noShowTitle', { token: visit.token })}
        description={t('opd.queue.noShowDescription')}
        confirmLabel={t('opd.queue.noShow')}
        destructive
        pending={noShow.isPending}
        onConfirm={() => run(noShow, t('opd.queue.noShowDone', { token: visit.token }))}
      />
    </div>
  );
}

/** /opd/desk, a doctor's (or nurse's) queue: call the next patient (F9), start, complete, no-show. */
export function DoctorDeskPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const me = useGetMyOpdDoctor({ query: { retry: false, staleTime: Infinity } });
  // A doctor sees their own queue; anyone else (a nurse) picks the doctor they assist.
  const pickedId = params.get('doctorId') ?? '';
  const departmentId = params.get('departmentId') ?? '';
  const doctorId = me.data?.id ?? pickedId;
  const canCall = usePermission('opd.queue.call');
  const queue = useGetOpdQueue(doctorId, undefined, {
    query: { enabled: !!doctorId, refetchInterval: REFRESH_MS },
  });
  const callNext = useCallNextOpdPatient();

  const doCall = () => {
    if (!doctorId || callNext.isPending) return;
    callNext.mutate(
      { doctorId },
      {
        onSuccess: (v) => {
          toast.success(t('opd.queue.calledToken', { token: v.token }));
          void queue.refetch();
        },
        onError: (err) => toast.error(opdError(t, err)),
      },
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F9' && canCall) {
        e.preventDefault();
        doCall();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (me.isLoading) return <Skeleton className="h-64 w-full" />;
  const counts = queue.data?.counts;

  return (
    <div className="space-y-4">
      <PageHeader
        title={me.data ? t('opd.queue.titleFor', { name: me.data.name }) : t('opd.queue.title')}
        description={t('opd.queue.description')}
        actions={
          <Can permission="opd.queue.call">
            <Button
              size="lg"
              className="min-h-12"
              disabled={!doctorId || callNext.isPending}
              onClick={doCall}
            >
              <BellRing aria-hidden />
              {t('opd.queue.callNext')}
              <kbd className="ml-1 rounded bg-primary-foreground/20 px-1 text-xs">F9</kbd>
            </Button>
          </Can>
        }
      />
      {!me.data && (
        <DoctorPicker
          departmentId={departmentId}
          doctorId={pickedId}
          onDepartment={(id) => setParams(id ? { departmentId: id } : {}, { replace: true })}
          onDoctor={(d) =>
            setParams(
              { ...(departmentId ? { departmentId } : {}), ...(d ? { doctorId: d.id } : {}) },
              { replace: true },
            )
          }
        />
      )}
      {!doctorId ? (
        <EmptyState icon={Stethoscope} title={t('opd.chooseDoctor')} />
      ) : queue.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : queue.data ? (
        <>
          {counts && (
            <p className="text-sm text-muted-foreground">
              {t('opd.queue.counts', {
                waiting: counts.waiting,
                completed: counts.completed,
                noShow: counts.noShow,
              })}
            </p>
          )}
          <section aria-label={t('opd.board.nowServing')} className="space-y-2">
            {queue.data.nowServing.length ? (
              queue.data.nowServing.map((v) => (
                <ServingCard key={v.id} visit={v} onChanged={() => void queue.refetch()} />
              ))
            ) : (
              <p className="rounded-lg border border-dashed p-4 text-muted-foreground">
                {t('opd.queue.nobody')}
              </p>
            )}
          </section>
          <section aria-label={t('opd.board.waiting')} className="rounded-lg border">
            <h2 className="border-b px-4 py-2 font-semibold">{t('opd.board.waiting')}</h2>
            {queue.data.waiting.length ? (
              <ol className="divide-y">
                {queue.data.waiting.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                    <span className="w-6 text-right text-sm text-muted-foreground">{v.position}</span>
                    <span className="w-20 font-mono text-lg font-semibold">{v.token}</span>
                    <span className="min-w-0 flex-1">
                      {v.patient.fullName}
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{v.patient.uhid}</span>
                    </span>
                    <FlagChips flags={v.priorityFlags} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="px-4 py-3 text-sm text-muted-foreground">{t('opd.board.noneWaiting')}</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
