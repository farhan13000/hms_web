import { AlertTriangle, Clock } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { recordOtTime, useGetOtCase } from '@/api/generated/ot/ot';
import type { OtCase } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AnaesthesiaPanel, NursingPanel } from './IntraOp';
import { ImplantsPanel } from './Implants';
import { OtTabs } from './OtTabs';
import { PacPanel, PreopPanel } from './PreopPanels';
import { useOtAction } from './useOtAction';
import { CASE_TONE, hhmm, POLL_MS, TIME_EVENTS, TIME_FIELD, timeBlock } from './utils';
import { WhoChecklist } from './WhoChecklist';

/**
 * One surgery case: patient, procedure and side in large type, theatre and team, the times bar (in OT, induction,
 * incision, closure, out: each only in order, incision only after the time-out), then tabs for pre-op (PAC and the
 * ward checklist), the WHO checklist, the anaesthesia record, nursing (counts, specimens, notes) and implants.
 */
export function CasePage() {
  const { id = '' } = useParams();
  const c = useGetOtCase(id, { query: { refetchInterval: POLL_MS } });
  if (c.isError) return <ErrorState error={c.error} onRetry={() => void c.refetch()} />;
  if (!c.data) return <Skeleton className="h-64 w-full" />;
  return (
    <>
      <OtTabs />
      <CaseView c={c.data} key={c.data.id} />
    </>
  );
}

function CaseView({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const inside = c.status === 'IN_OT';
  const [tab, setTab] = useState(inside ? 'who' : c.status === 'PACU' || c.status === 'DONE' ? 'anaesthesia' : 'preop');
  return (
    <div className="space-y-4">
      <header className="space-y-2 rounded-lg border p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{c.patient.fullName}</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{c.caseNo}</span> · <span className="font-mono">{c.ipNo}</span> ·{' '}
              <span className="font-mono">{c.patient.uhid}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={CASE_TONE[c.status] ?? 'neutral'}>{t(`ot.status.${c.status}`)}</StatusBadge>
            <StatusBadge tone={c.priority === 'EMERGENCY' ? 'danger' : c.priority === 'URGENT' ? 'warning' : 'neutral'}>
              {t(`ot.priority.${c.priority}`)}
            </StatusBadge>
          </div>
        </div>
        <p className="text-xl font-semibold">
          {c.procedure.name}
          {c.procedureDetail ? ` · ${c.procedureDetail}` : ''}
          {c.side !== 'NA' && (
            <span className="ml-2 rounded-md bg-red-700 px-2 py-0.5 text-white" data-testid="case-side">
              {t(`ot.side.${c.side}`)}
            </span>
          )}
        </p>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>{t('ot.case.surgeon', { name: c.surgeon.name })}</span>
          <span>{t('ot.case.anaesthetist', { name: c.anaesthetist?.name ?? '—' })}</span>
          <span>{t(`ot.anaesthesia.${c.anaesthesiaType}`)}</span>
          <span>
            {c.theatre
              ? t('ot.case.theatre', {
                  theatre: `${c.theatre.code} · ${c.theatre.name}`,
                  at: c.schedStart ? formatDateTime(c.schedStart) : '—',
                })
              : t('ot.case.notScheduled')}
          </span>
        </p>
        {c.diagnosis && <p className="text-sm">{t('ot.case.diagnosis', { text: c.diagnosis })}</p>}
        {c.emergencyOverride && (
          <p className="flex items-start gap-2 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('ot.case.override', { reason: c.emergencyOverride.reason, by: c.emergencyOverride.by.name })}
          </p>
        )}
        {!c.readiness.ready && ['REQUESTED', 'SCHEDULED'].includes(c.status) && (
          <p className="text-sm text-amber-800">{t('ot.case.missing', { items: c.readiness.missing.join('; ') })}</p>
        )}
        <TimesBar c={c} />
      </header>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex-wrap">
          {(['preop', 'who', 'anaesthesia', 'nursing', 'implants'] as const).map((k) => (
            <TabsTrigger key={k} value={k} className="min-h-11">
              {t(`ot.case.tabs.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="preop" className="grid gap-4 pt-2 lg:grid-cols-2">
          <PacPanel c={c} />
          <PreopPanel c={c} />
        </TabsContent>
        <TabsContent value="who" className="pt-2">
          <WhoChecklist c={c} />
        </TabsContent>
        <TabsContent value="anaesthesia" className="pt-2">
          <AnaesthesiaPanel c={c} />
        </TabsContent>
        <TabsContent value="nursing" className="pt-2">
          <NursingPanel c={c} />
        </TabsContent>
        <TabsContent value="implants" className="pt-2">
          <ImplantsPanel c={c} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function TimesBar({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const can = usePermission('ot.checklist');
  const { busy, run } = useOtAction();
  return (
    <ol className="flex flex-wrap gap-2 pt-1" aria-label={t('ot.times.title')}>
      {TIME_EVENTS.map((e) => {
        const at = c.times[TIME_FIELD[e]];
        const block = timeBlock(c, e);
        return (
          <li key={e}>
            {at ? (
              <span className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-emerald-50 px-3 text-sm font-medium text-emerald-900 ring-1 ring-emerald-600/30">
                <Clock className="size-4" aria-hidden />
                {t(`ot.times.${e}`)} {hhmm(at)}
              </span>
            ) : (
              <Button
                type="button"
                variant="outline"
                className={cn('min-h-11', e === 'INCISION' && block === 'timeOutFirst' && 'border-dashed')}
                disabled={!can || busy || !!block}
                title={block ? t(`ot.times.block.${block}`) : undefined}
                onClick={() => void run(() => recordOtTime(c.id, { event: e }), t('ot.times.saved', { event: t(`ot.times.${e}`) }))}
              >
                {t(`ot.times.${e}`)}
              </Button>
            )}
          </li>
        );
      })}
      {!c.incisionAllowed && c.times.inOt && !c.times.incision && (
        <li className="flex items-center text-sm text-amber-800">{t('ot.times.block.timeOutFirst')}</li>
      )}
    </ol>
  );
}
