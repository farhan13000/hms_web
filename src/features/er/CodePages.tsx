import { useQueryClient } from '@tanstack/react-query';
import { Siren } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { addCodeEvent, closeCode, useGetCode, useListCodes } from '@/api/generated/er/er';
import type { ErCloseCodeOutcome, ErCode, ErCodeEventInput } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime, formatTime } from '@/lib/format';
import { ActivateCodeButton } from './ActivateCode';
import { ErTabs } from './ErTabs';
import {
  CODE_EVENT_KINDS,
  CODE_MILESTONES,
  CODE_OUTCOMES,
  erErrorText,
  invalidateEr,
  POLL_MS,
  seconds,
} from './utils';

/** /er/codes: today's and recent codes, running ones first. */
export function CodesListPage() {
  const { t } = useTranslation();
  const list = useListCodes({}, { query: { refetchInterval: POLL_MS } });
  const rows = [...(list.data ?? [])].sort((a, b) =>
    a.status === b.status ? b.activatedAt.localeCompare(a.activatedAt) : a.status === 'ACTIVE' ? -1 : 1,
  );
  return (
    <>
      <PageHeader
        title={t('er.codes.title')}
        description={t('er.codes.description')}
        actions={<ActivateCodeButton />}
      />
      <ErTabs />
      {list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={Siren} title={t('er.codes.emptyTitle')} description={t('er.codes.emptyText')} />
      ) : (
        <ul className="divide-y rounded-lg border" aria-label={t('er.codes.title')}>
          {rows.map((c) => (
            <li key={c.id}>
              <Link
                to={`/er/codes/${c.id}`}
                className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2 hover:bg-muted"
              >
                <span className="font-mono">{c.codeNo}</span>
                <span className="font-semibold">{t(`er.codeType.${c.type}`)}</span>
                <span>{c.location}</span>
                {c.patient && <span>{c.patient.fullName}</span>}
                <span className="text-muted-foreground">{formatDateTime(c.activatedAt)}</span>
                <StatusBadge tone={c.status === 'ACTIVE' ? 'danger' : 'neutral'}>
                  {t(`er.codes.status.${c.status}`)}
                </StatusBadge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * One code: live timeline with one-tap events (team arrived, CPR, rhythm, shock, drug, airway, milestones such as
 * door / ECG / CT / needle), the key intervals, and close with the outcome. Refreshes every 15 s so every screen in
 * the room shows the same timeline.
 */
export function CodePage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const code = useGetCode(id, { query: { refetchInterval: POLL_MS } });
  if (code.isError) return <ErrorState error={code.error} onRetry={() => void code.refetch()} />;
  if (!code.data) return <Skeleton className="h-64 w-full" />;
  const c = code.data;
  return (
    <>
      <PageHeader
        title={t('er.codes.codeTitle', { type: t(`er.codeType.${c.type}`), no: c.codeNo })}
        description={[
          c.location,
          c.patient?.fullName,
          t('er.codes.activatedAt', { at: formatTime(c.activatedAt), by: c.activatedBy.name }),
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          c.visitId ? (
            <Button asChild variant="outline" className="min-h-11">
              <Link to={`/er/visits/${c.visitId}`}>{t('er.codes.openVisit')}</Link>
            </Button>
          ) : undefined
        }
      />
      <ErTabs />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-4">
          {c.status === 'ACTIVE' ? (
            <Can
              permission="code.record"
              fallback={<p className="text-muted-foreground">{t('er.codes.readOnly')}</p>}
            >
              <EventPad code={c} />
            </Can>
          ) : (
            <p className="rounded-md border bg-muted/40 px-3 py-2">
              {t('er.codes.closedLine', {
                outcome: c.outcome ? t(`er.codeOutcome.${c.outcome}`) : '',
                at: c.closedAt ? formatDateTime(c.closedAt) : '',
                by: c.closedBy?.name ?? '',
              })}
            </p>
          )}
          <Timeline code={c} />
        </div>
        <Intervals code={c} />
      </div>
    </>
  );
}

function EventPad({ code }: { code: ErCode }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const send = (body: ErCodeEventInput) => {
    setBusy(true);
    addCodeEvent(code.id, { ...body, ...(detail.trim() ? { detail: detail.trim() } : {}) })
      .then(() => {
        setDetail('');
        return invalidateEr(queryClient);
      })
      .catch((e: unknown) => toast.error(erErrorText(t, e)))
      .finally(() => setBusy(false));
  };
  const done = new Set(Object.keys(code.milestones));
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={t('er.codes.record')}>
      <Field>
        <FieldLabel htmlFor={`${id}-detail`}>{t('er.codes.detail')}</FieldLabel>
        <Input
          id={`${id}-detail`}
          className="h-11"
          value={detail}
          placeholder={t('er.codes.detailHint')}
          onChange={(e) => setDetail(e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CODE_EVENT_KINDS.map((k) => (
          <Button
            key={k}
            type="button"
            variant="outline"
            className="h-14 text-base"
            disabled={
              busy || (k === 'NOTE' && !detail.trim()) || (k === 'TEAM_ARRIVED' && !!code.teamArrivedAt)
            }
            onClick={() => send({ kind: k })}
          >
            {t(`er.codeEvent.${k}`)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('er.codes.milestones')}>
        {CODE_MILESTONES.map((m) => (
          <Button
            key={m}
            type="button"
            variant={done.has(m) ? 'secondary' : 'outline'}
            className="min-h-11"
            disabled={busy || done.has(m)}
            onClick={() => send({ kind: 'MILESTONE', milestone: m })}
          >
            {t(`er.milestone.${m}`)}
            {done.has(m) && ` ✓ ${formatTime(code.milestones[m] ?? '')}`}
          </Button>
        ))}
      </div>
      <Button variant="destructive" className="min-h-11" onClick={() => setClosing(true)}>
        {t('er.codes.close')}
      </Button>
      {closing && <CloseDialog code={code} onClose={() => setClosing(false)} />}
    </section>
  );
}

function CloseDialog({ code, onClose }: { code: ErCode; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState<ErCloseCodeOutcome>('ROSC');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    closeCode(code.id, { outcome, note: note.trim() || null })
      .then(() => {
        toast.success(t('er.codes.closed'));
        onClose();
        return invalidateEr(queryClient);
      })
      .catch((err: unknown) => toast.error(erErrorText(t, err)))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('er.codes.closeTitle')}</DialogTitle>
            <DialogDescription>{t('er.codes.closeText')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-outcome`}>{t('er.codes.outcome')}</FieldLabel>
            <NativeSelect
              id={`${id}-outcome`}
              value={outcome}
              options={CODE_OUTCOMES.map((o) => [o, t(`er.codeOutcome.${o}`)])}
              onChange={(e) => setOutcome(e.target.value as ErCloseCodeOutcome)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>{t('er.codes.note')}</FieldLabel>
            <Textarea id={`${id}-note`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="destructive" className="min-h-11" disabled={busy}>
              {t('er.codes.close')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Timeline({ code }: { code: ErCode }) {
  const { t } = useTranslation();
  if (code.events.length === 0) return <p className="text-muted-foreground">{t('er.codes.noEvents')}</p>;
  return (
    <ol className="space-y-1 border-l-2 border-red-700 pl-4" aria-label={t('er.codes.timeline')}>
      {[...code.events].reverse().map((e) => (
        <li key={e.id} className="text-sm">
          <span className="font-mono font-semibold">{formatTime(e.at)}</span>{' '}
          <span className="font-medium">
            {e.kind === 'MILESTONE' && e.milestone
              ? t(`er.milestone.${e.milestone}`, { defaultValue: e.milestone })
              : t(`er.codeEvent.${e.kind}`, { defaultValue: e.kind })}
          </span>
          {e.detail && <span> · {e.detail}</span>}
          <span className="text-muted-foreground"> · {e.by.name}</span>
        </li>
      ))}
    </ol>
  );
}

function Intervals({ code }: { code: ErCode }) {
  const { t } = useTranslation();
  const rows = [
    ['teamResponse', code.intervals.teamResponseSeconds],
    ['doorToEcg', code.intervals.doorToEcg],
    ['doorToCt', code.intervals.doorToCt],
    ['doorToNeedle', code.intervals.doorToNeedle],
    ['doorToBalloon', code.intervals.doorToBalloon],
  ] as const;
  return (
    <dl className="h-fit space-y-2 rounded-lg border p-4" aria-label={t('er.codes.intervals')}>
      {rows.map(([k, s]) => (
        <div key={k} className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t(`er.codes.interval.${k}`)}</dt>
          <dd className="font-mono font-semibold">{seconds(t, s)}</dd>
        </div>
      ))}
    </dl>
  );
}
