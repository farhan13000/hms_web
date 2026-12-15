import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { setIpdBedStatus, useGetIpdBedBoard } from '@/api/generated/ipd/ipd';
import type { IpdBoardBed } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { IpdTabs } from './IpdTabs';
import { elapsed, invalidateIpd, ipdErrorText, minutesSince, POLL_MS } from './utils';

/**
 * Housekeeping (W9): beds waiting to be cleaned, oldest first, with the time since discharge. Start → Ready makes
 * the bed free again on the board. Terminal cleaning (after isolation / death) is marked.
 */
export function HousekeepingPage() {
  const { t } = useTranslation();
  const query = useGetIpdBedBoard({ status: 'CLEANING' }, { query: { refetchInterval: POLL_MS } });
  // tick once a minute so the timers move between polls
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const beds = [...(query.data?.beds ?? [])].sort((a, b) => a.statusSince.localeCompare(b.statusSince));

  return (
    <>
      <PageHeader title={t('ipd.hk.title')} description={t('ipd.hk.description')} />
      <IpdTabs />
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : beds.length === 0 ? (
        <EmptyState icon={Sparkles} title={t('ipd.hk.empty')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {beds.map((b) => (
            <CleaningCard key={b.id} bed={b} now={now} />
          ))}
        </ul>
      )}
    </>
  );
}

function CleaningCard({ bed, now }: { bed: IpdBoardBed; now: number }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canClean = usePermission('ipd.bed.status');
  const [busy, setBusy] = useState(false);
  const act = async (action: 'START_CLEANING' | 'READY') => {
    setBusy(true);
    try {
      await setIpdBedStatus(bed.id, { action });
      toast.success(t(`ipd.bedActions.done.${action}`, { bed: bed.code }));
      await invalidateIpd(queryClient);
    } catch (err) {
      toast.error(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li
      className={cn('space-y-2 rounded-lg border p-4', bed.flags.cleaningOverdue && 'border-red-500 bg-red-50')}
      data-testid={`hk-${bed.code}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-lg font-semibold">{bed.code}</p>
          <p className="text-sm text-muted-foreground">
            {bed.ward.name}
            {bed.roomCode ? ` · ${bed.roomCode}` : ''}
          </p>
        </div>
        {bed.cleaningType === 'TERMINAL' && <StatusBadge tone="danger">{t('ipd.hk.terminal')}</StatusBadge>}
      </div>
      <p className="text-sm">
        {t('ipd.hk.waiting', { time: elapsed(t, minutesSince(bed.statusSince, now)) })}
        {bed.cleaningStartedAt && (
          <span className="block">{t('ipd.hk.started', { time: elapsed(t, minutesSince(bed.cleaningStartedAt, now)) })}</span>
        )}
      </p>
      {bed.flags.cleaningOverdue && (
        <p className="flex items-center gap-1 text-sm font-semibold text-red-800">
          <AlertTriangle aria-hidden className="size-4" />
          {t('ipd.hk.overdue')}
        </p>
      )}
      {canClean && (
        <div className="flex gap-2">
          {!bed.cleaningStartedAt && (
            <Button variant="outline" className="min-h-11 flex-1" disabled={busy} onClick={() => void act('START_CLEANING')}>
              {t('ipd.bedActions.START_CLEANING')}
            </Button>
          )}
          <Button className="min-h-11 flex-1" disabled={busy} onClick={() => void act('READY')}>
            {t('ipd.bedActions.READY')}
          </Button>
        </div>
      )}
    </li>
  );
}
