import { Pencil } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { updateIcuStay, useGetIcuStay } from '@/api/generated/icu/icu';
import type { IcuStay } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { FamilyPanel, TransferPanel } from './Closing';
import { Flowsheet } from './Flowsheet';
import { IcuTabs } from './IcuTabs';
import { Rounds } from './Rounds';
import { Support } from './Support';
import { Trends } from './Trends';
import { useIcuAction } from './useIcuAction';
import { CODE_STATUSES, num, PHASES, POLL_MS } from './utils';

const TABS = ['flowsheet', 'trends', 'support', 'rounds', 'family', 'transfer'] as const;

/** W8 one ICU stay: the header (bed, day, weight, code status, phase), then flowsheet, trends, support, rounds, family, transfer out. */
export function StayPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const stay = useGetIcuStay(id, { query: { refetchInterval: POLL_MS * 2 } });
  const [tab, setTab] = useState<string>('flowsheet');
  if (stay.isError) return <ErrorState error={stay.error} onRetry={() => void stay.refetch()} />;
  if (!stay.data) return <Skeleton className="h-96 w-full" />;
  const s = stay.data;
  return (
    <>
      <PageHeader
        title={s.patient?.fullName ?? t('icu.stay.title')}
        description={`${s.patient?.uhid ?? ''} · ${s.ipNo} · ${s.ward?.name ?? ''} ${s.bed?.code ?? ''}`}
        actions={
          !s.closedAt && (
            <Can permission="icu.admit">
              <EditStayButton stay={s} />
            </Can>
          )
        }
      />
      <IcuTabs />
      <StayHeader stay={s} />
      <Tabs value={tab} onValueChange={setTab} className="mt-4">
        <TabsList className="flex-wrap">
          {TABS.map((k) => (
            <TabsTrigger key={k} value={k} className="min-h-11">
              {t(`icu.stay.tabs.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="flowsheet">
          <Flowsheet stay={s} />
        </TabsContent>
        <TabsContent value="trends">
          <Trends stay={s} />
        </TabsContent>
        <TabsContent value="support">
          <Support stay={s} />
        </TabsContent>
        <TabsContent value="rounds">
          <Rounds stay={s} />
        </TabsContent>
        <TabsContent value="family">
          <FamilyPanel stay={s} />
        </TabsContent>
        <TabsContent value="transfer">
          <TransferPanel stay={s} />
        </TabsContent>
      </Tabs>
    </>
  );
}

function StayHeader({ stay: s }: { stay: IcuStay }) {
  const { t } = useTranslation();
  const items: [string, React.ReactNode][] = [
    ['day', t('icu.day', { n: s.day })],
    ['weight', s.weightKg !== null ? `${s.weightKg} kg` : t('icu.stay.noWeight')],
    ['phase', t(`icu.phase.${s.phase}`)],
    ['sofa', s.sofa?.total ?? '—'],
    ['apache', s.apache2 ?? '—'],
    ['admitted', formatDateTime(s.admittedAt)],
  ];
  return (
    <div className="space-y-2 rounded-lg border p-3" data-testid="stay-header">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={s.codeStatus === 'FULL' ? 'info' : 'danger'}>{t(`icu.codeStatus.${s.codeStatus}`)}</StatusBadge>
        {s.closedAt && (
          <StatusBadge tone="neutral">
            {t('icu.stay.closed', { outcome: t(`icu.outcome.${s.outcome ?? 'STEP_DOWN'}`), at: formatDateTime(s.closedAt) })}
          </StatusBadge>
        )}
        <span className="text-sm">{s.diagnosis}</span>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {items.map(([k, v]) => (
          <div key={k} className="flex gap-1">
            <dt className="text-muted-foreground">{t(`icu.stay.${k}`)}:</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {s.weightKg === null && s.infusions.some((i) => i.pressor && !i.stoppedAt) && (
        <p className="text-sm font-medium text-amber-800">{t('icu.stay.weightForDose')}</p>
      )}
    </div>
  );
}

function EditStayButton({ stay: s }: { stay: IcuStay }) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [weight, setWeight] = useState(s.weightKg?.toString() ?? '');
  const [codeStatus, setCodeStatus] = useState<string>(s.codeStatus);
  const [phase, setPhase] = useState<string>(s.phase);
  const [diagnosis, setDiagnosis] = useState(s.diagnosis);
  const [apache, setApache] = useState(s.apache2?.toString() ?? '');
  const [error, setError] = useState('');
  const { busy, run } = useIcuAction();
  const openIt = () => {
    setWeight(s.weightKg?.toString() ?? '');
    setCodeStatus(s.codeStatus);
    setPhase(s.phase);
    setDiagnosis(s.diagnosis);
    setApache(s.apache2?.toString() ?? '');
    setError('');
    setOpen(true);
  };
  const submit = async () => {
    const w = num(weight);
    const a = num(apache);
    if (weight && (w === undefined || w <= 0 || w > 400)) return setError(t('icu.start.errors.weight'));
    if (apache && (a === undefined || !Number.isInteger(a) || a < 0 || a > 71)) return setError(t('icu.start.errors.apache'));
    const ok = await run(
      () =>
        updateIcuStay(s.id, {
          version: s.version,
          weightKg: w ?? null,
          apache2: a ?? null,
          codeStatus: codeStatus as IcuStay['codeStatus'],
          phase: phase as IcuStay['phase'],
          diagnosis: diagnosis.trim(),
        }),
      t('icu.stay.saved'),
      (err) => {
        // someone else changed the stay: say so in the dialog
        if (problemOf(err)?.code !== 'VERSION_CONFLICT') return false;
        setError(t('icu.errors.VERSION_CONFLICT'));
        return true;
      },
    );
    if (ok) setOpen(false);
  };
  return (
    <>
      <Button variant="outline" className="min-h-11" onClick={openIt}>
        <Pencil aria-hidden />
        {t('icu.stay.edit')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('icu.stay.edit')}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-w`}>{t('icu.start.weight')}</FieldLabel>
              <Input id={`${id}-w`} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-a`}>{t('icu.start.apache')}</FieldLabel>
              <Input id={`${id}-a`} inputMode="numeric" value={apache} onChange={(e) => setApache(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-c`}>{t('icu.start.codeStatus')}</FieldLabel>
              <NativeSelect
                id={`${id}-c`}
                value={codeStatus}
                options={CODE_STATUSES.map((c) => [c, t(`icu.codeStatus.${c}`)])}
                onChange={(e) => setCodeStatus(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-p`}>{t('icu.stay.phase')}</FieldLabel>
              <NativeSelect
                id={`${id}-p`}
                value={phase}
                options={PHASES.map((p) => [p, t(`icu.phase.${p}`)])}
                onChange={(e) => setPhase(e.target.value)}
              />
            </Field>
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={`${id}-d`}>{t('icu.start.diagnosis')}</FieldLabel>
              <Input id={`${id}-d`} maxLength={300} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
            </Field>
          </div>
          {error && <FieldError>{error}</FieldError>}
          <DialogFooter>
            <Button variant="outline" className="min-h-11" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button className="min-h-11" disabled={busy} onClick={() => void submit()}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
