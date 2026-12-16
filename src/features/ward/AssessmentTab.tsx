import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  useGetNursingAssessment,
  useListNursingRiskScores,
  useRecordNursingRiskScore,
  useSaveNursingAssessment,
} from '@/api/generated/nursing/nursing';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge, type StatusTone } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  BRADEN_ITEMS,
  bradenScore,
  invalidateNursing,
  morseScore,
  problemCode,
  wardErrorText,
  type BradenItems,
  type MorseItems,
} from './utils';

const LEVEL_TONE: Record<string, StatusTone> = {
  LOW: 'success',
  NONE: 'success',
  MILD: 'info',
  MODERATE: 'warning',
  HIGH: 'danger',
  SEVERE: 'danger',
};

/** The nursing assessment (M04 W6): the admission assessment sections, then the Morse fall and Braden scores. */
export function AssessmentTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const has = usePermissions();
  const canWrite = live && has('nursing.notes.write');
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <MorseCard admissionId={admissionId} canWrite={canWrite} />
        <BradenCard admissionId={admissionId} canWrite={canWrite} />
      </div>
      <ScoreHistory admissionId={admissionId} />
      <AdmissionAssessment admissionId={admissionId} canWrite={canWrite} />
    </div>
  );
}

function Choice<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  disabled: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex flex-wrap gap-1">
        {options.map(([v, text]) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={value === v}
            disabled={disabled}
            onClick={() => onChange(v)}
            className={cn(
              'min-h-11 rounded-md border px-3 text-sm',
              value === v ? 'border-clinical bg-clinical/10 font-semibold' : 'hover:bg-muted',
            )}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function useRecordRisk(admissionId: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const record = useRecordNursingRiskScore();
  const save = (data: Parameters<typeof record.mutate>[0]['data']) =>
    record.mutate(
      { admissionId, data },
      {
        onSuccess: (row) => {
          toast.success(t('ward.risk.saved', { score: row.score }));
          void invalidateNursing(queryClient);
        },
        onError: (err) => toast.error(wardErrorText(t, err)),
      },
    );
  return { save, pending: record.isPending };
}

function MorseCard({ admissionId, canWrite }: { admissionId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const [m, setM] = useState<MorseItems>({
    historyOfFalling: false,
    secondaryDiagnosis: false,
    ambulatoryAid: 'NONE',
    ivOrHeparinLock: false,
    gait: 'NORMAL',
    mentalStatus: 'ORIENTED',
  });
  const { save, pending } = useRecordRisk(admissionId);
  const total = morseScore(m);
  const yesNo: [boolean, string][] = [
    [false, t('ward.no')],
    [true, t('ward.yes')],
  ];
  const set =
    <K extends keyof MorseItems>(k: K) =>
    (v: MorseItems[K]) =>
      setM({ ...m, [k]: v });
  return (
    <section className="space-y-3 rounded-lg border bg-background p-4" aria-label={t('ward.risk.morse')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{t('ward.risk.morse')}</h2>
        <p aria-live="polite" className="flex items-center gap-2">
          <span className="text-2xl font-bold tabular-nums">{total.score}</span>
          <StatusBadge tone={LEVEL_TONE[total.level] ?? 'neutral'}>
            {t(`ward.risk.level.${total.level}`)}
          </StatusBadge>
        </p>
      </div>
      <Choice
        label={t('ward.risk.m.historyOfFalling')}
        value={m.historyOfFalling}
        options={yesNo}
        onChange={set('historyOfFalling')}
        disabled={!canWrite}
      />
      <Choice
        label={t('ward.risk.m.secondaryDiagnosis')}
        value={m.secondaryDiagnosis}
        options={yesNo}
        onChange={set('secondaryDiagnosis')}
        disabled={!canWrite}
      />
      <Choice
        label={t('ward.risk.m.ambulatoryAid')}
        value={m.ambulatoryAid}
        options={(['NONE', 'CRUTCHES_CANE_WALKER', 'FURNITURE'] as const).map((v) => [
          v,
          t(`ward.risk.m.aid.${v}`),
        ])}
        onChange={set('ambulatoryAid')}
        disabled={!canWrite}
      />
      <Choice
        label={t('ward.risk.m.ivOrHeparinLock')}
        value={m.ivOrHeparinLock}
        options={yesNo}
        onChange={set('ivOrHeparinLock')}
        disabled={!canWrite}
      />
      <Choice
        label={t('ward.risk.m.gait')}
        value={m.gait}
        options={(['NORMAL', 'WEAK', 'IMPAIRED'] as const).map((v) => [v, t(`ward.risk.m.gaitV.${v}`)])}
        onChange={set('gait')}
        disabled={!canWrite}
      />
      <Choice
        label={t('ward.risk.m.mentalStatus')}
        value={m.mentalStatus}
        options={(['ORIENTED', 'FORGETS_LIMITATIONS'] as const).map((v) => [v, t(`ward.risk.m.mental.${v}`)])}
        onChange={set('mentalStatus')}
        disabled={!canWrite}
      />
      {canWrite && (
        <Button className="min-h-11" disabled={pending} onClick={() => save({ kind: 'MORSE', items: m })}>
          {t('ward.risk.save')}
        </Button>
      )}
    </section>
  );
}

function BradenCard({ admissionId, canWrite }: { admissionId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const [b, setB] = useState<BradenItems>({
    sensoryPerception: 4,
    moisture: 4,
    activity: 4,
    mobility: 4,
    nutrition: 4,
    frictionShear: 3,
  });
  const { save, pending } = useRecordRisk(admissionId);
  const total = bradenScore(b);
  return (
    <section className="space-y-3 rounded-lg border bg-background p-4" aria-label={t('ward.risk.braden')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{t('ward.risk.braden')}</h2>
        <p aria-live="polite" className="flex items-center gap-2">
          <span className="text-2xl font-bold tabular-nums">{total.score}</span>
          <StatusBadge tone={LEVEL_TONE[total.level] ?? 'neutral'}>
            {t(`ward.risk.level.${total.level}`)}
          </StatusBadge>
        </p>
      </div>
      {BRADEN_ITEMS.map(([k, max]) => (
        <Choice
          key={k}
          label={t(`ward.risk.b.${k}`)}
          value={b[k]}
          options={Array.from({ length: max }, (_, i) => [i + 1, String(i + 1)] as [number, string])}
          onChange={(v) => setB({ ...b, [k]: v })}
          disabled={!canWrite}
        />
      ))}
      <p className="text-xs text-muted-foreground">{t('ward.risk.bradenHint')}</p>
      {canWrite && (
        <Button className="min-h-11" disabled={pending} onClick={() => save({ kind: 'BRADEN', items: b })}>
          {t('ward.risk.save')}
        </Button>
      )}
    </section>
  );
}

function ScoreHistory({ admissionId }: { admissionId: string }) {
  const { t } = useTranslation();
  const list = useListNursingRiskScores(admissionId);
  if (list.isPending) return <Skeleton className="h-16" />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (list.data.items.length === 0) return null;
  return (
    <ul className="divide-y rounded-lg border text-sm" aria-label={t('ward.risk.history')}>
      {list.data.items.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-3 p-2">
          <span className="w-36 text-muted-foreground">{formatDateTime(r.at)}</span>
          <span className="w-24 font-medium">{t(`ward.risk.kind.${r.kind}`)}</span>
          <span className="w-10 font-bold tabular-nums">{r.score}</span>
          <StatusBadge tone={LEVEL_TONE[r.level] ?? 'neutral'}>{t(`ward.risk.level.${r.level}`)}</StatusBadge>
          <span className="ml-auto text-muted-foreground">{r.recordedBy.name}</span>
        </li>
      ))}
    </ul>
  );
}

const SECTIONS = [
  'complaints',
  'skin',
  'mobility',
  'diet',
  'elimination',
  'devices',
  'psychosocial',
] as const;
const assessmentSchema = z.object(
  Object.fromEntries(SECTIONS.map((s) => [s, z.string().trim().max(5000)])) as Record<
    (typeof SECTIONS)[number],
    z.ZodString
  >,
);

function AdmissionAssessment({ admissionId, canWrite }: { admissionId: string; canWrite: boolean }) {
  const query = useGetNursingAssessment(admissionId, { query: { retry: false } });
  if (query.isPending) return <Skeleton className="h-40" />;
  const missing = query.isError && problemCode(query.error) === 'ASSESSMENT_NOT_FOUND';
  if (query.isError && !missing)
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = (query.data?.data ?? {}) as Record<string, unknown>;
  const initial = Object.fromEntries(
    SECTIONS.map((s) => [s, typeof data[s] === 'string' ? data[s] : '']),
  ) as Record<(typeof SECTIONS)[number], string>;
  return (
    <AssessmentForm
      key={query.data?.updatedAt ?? 'new'}
      admissionId={admissionId}
      canWrite={canWrite}
      initial={initial}
      updated={query.data ? `${query.data.updatedBy.name} · ${formatDateTime(query.data.updatedAt)}` : null}
    />
  );
}

function AssessmentForm({
  admissionId,
  canWrite,
  initial,
  updated,
}: {
  admissionId: string;
  canWrite: boolean;
  initial: Record<(typeof SECTIONS)[number], string>;
  updated: string | null;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const save = useSaveNursingAssessment();
  const form = useForm({ resolver: zodResolver(assessmentSchema), defaultValues: initial });
  const submit = form.handleSubmit((v) =>
    save.mutate(
      { admissionId, data: { data: v } },
      {
        onSuccess: () => {
          toast.success(t('ward.assessment.saved'));
          void invalidateNursing(queryClient);
        },
        onError: (err) => toast.error(wardErrorText(t, err)),
      },
    ),
  );
  return (
    <form
      aria-label={t('ward.assessment.title')}
      className="space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(e) => void submit(e)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{t('ward.assessment.title')}</h2>
        <p className="text-xs text-muted-foreground">{updated ?? t('ward.assessment.notYet')}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {SECTIONS.map((s) => (
          <FormField
            key={s}
            id={`${id}-${s}`}
            label={t(`ward.assessment.s.${s}`)}
            error={form.formState.errors[s]}
          >
            <Textarea id={`${id}-${s}`} rows={2} readOnly={!canWrite} {...form.register(s)} />
          </FormField>
        ))}
      </div>
      {canWrite && (
        <Button type="submit" className="min-h-11" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('ward.assessment.save')}
        </Button>
      )}
    </form>
  );
}
