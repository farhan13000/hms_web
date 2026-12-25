import { BellRing, Check } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ackIcuAlarm, useListIcuAlarms } from '@/api/generated/icu/icu';
import type { IcuAlarm } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { IcuTabs } from './IcuTabs';
import { useIcuAction } from './useIcuAction';
import { POLL_MS, sortAlarms } from './utils';

/**
 * Open alarms, CRISIS first: bed, patient, the value against the limit, how long it has rung and who has been told
 * (0 nurse, 1 + in-charge, 2 + resident). Acknowledge with an optional note. Used on the board and on /icu/alarms.
 */
export function AlarmList({ alarms, tv = false }: { alarms: readonly IcuAlarm[]; tv?: boolean }) {
  const { t } = useTranslation();
  const [acking, setAcking] = useState<IcuAlarm | null>(null);
  if (alarms.length === 0) return null;
  return (
    <section aria-label={t('icu.alarms.title')} className="space-y-2">
      <ul className="space-y-2">
        {sortAlarms(alarms).map((a) => (
          <li
            key={a.id}
            data-testid={`alarm-${a.id}`}
            className={cn(
              'flex flex-wrap items-center gap-3 rounded-lg border-l-8 px-3 py-2',
              a.ackedAt
                ? 'border-slate-300 bg-slate-50'
                : a.priority === 'CRISIS'
                  ? 'border-red-700 bg-red-50'
                  : 'border-amber-500 bg-amber-50',
              tv && 'text-2xl',
            )}
          >
            <BellRing className="size-5 shrink-0" aria-hidden />
            <span className="font-semibold">{t(`icu.priority.${a.priority}`)}</span>
            <span className="font-mono">{a.bedCode ?? '—'}</span>
            <Link to={`/icu/stays/${a.stayId}`} className="underline underline-offset-2">
              {a.patient?.fullName ?? '—'}
            </Link>
            <span>
              {t('icu.alarms.reading', {
                param: t(`icu.param.${a.param}`, { defaultValue: a.param }),
                value: a.value,
                direction: t(`icu.alarms.${a.direction}`),
                limit: a.limit,
              })}
            </span>
            <span className="text-sm text-muted-foreground">{formatTime(a.raisedAt)}</span>
            <span className="text-sm">{t(`icu.alarms.level.${a.level}`, { defaultValue: '' })}</span>
            {a.ackedAt ? (
              <span className="ml-auto text-sm text-muted-foreground">
                {t('icu.alarms.ackedBy', { name: a.ackedBy?.name ?? '', at: formatDateTime(a.ackedAt) })}
              </span>
            ) : (
              <Can permission="icu.alarm">
                <Button className="ml-auto min-h-11" onClick={() => setAcking(a)}>
                  <Check aria-hidden />
                  {t('icu.alarms.ack')}
                </Button>
              </Can>
            )}
          </li>
        ))}
      </ul>
      <AckDialog alarm={acking} onClose={() => setAcking(null)} />
    </section>
  );
}

function AckDialog({ alarm, onClose }: { alarm: IcuAlarm | null; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const [note, setNote] = useState('');
  const { busy, run } = useIcuAction();
  const submit = async () => {
    if (!alarm) return;
    const ok = await run(
      () => ackIcuAlarm(alarm.id, note.trim() ? { note: note.trim() } : {}),
      t('icu.alarms.acked'),
    );
    if (ok) {
      setNote('');
      onClose();
    }
  };
  return (
    <Dialog open={!!alarm} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('icu.alarms.ackTitle')}</DialogTitle>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor={id}>{t('icu.alarms.note')}</FieldLabel>
          <Input
            id={id}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
            autoFocus
          />
        </Field>
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="min-h-11" disabled={busy} onClick={() => void submit()}>
            {t('icu.alarms.ack')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** /icu/alarms: every open alarm of the ICUs (reading the list also escalates overdue ones). */
export function AlarmsPage() {
  const { t } = useTranslation();
  const alarms = useListIcuAlarms({ status: 'OPEN' }, { query: { refetchInterval: POLL_MS } });
  return (
    <>
      <PageHeader title={t('icu.alarms.title')} description={t('icu.alarms.description')} />
      <IcuTabs />
      {alarms.isError ? (
        <ErrorState error={alarms.error} onRetry={() => void alarms.refetch()} />
      ) : !alarms.data ? (
        <Skeleton className="h-40 w-full" />
      ) : alarms.data.length === 0 ? (
        <EmptyState icon={BellRing} title={t('icu.alarms.emptyTitle')} description={t('icu.alarms.emptyText')} />
      ) : (
        <AlarmList alarms={alarms.data} />
      )}
    </>
  );
}
