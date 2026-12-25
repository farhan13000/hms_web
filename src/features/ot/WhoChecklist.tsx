import { CheckCircle2, Lock, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addOtChecklistAddendum, completeOtChecklist } from '@/api/generated/ot/ot';
import type { OtCase, OtChecklistInput } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MarkToggle } from './PreopPanels';
import { useOtAction } from './useOtAction';
import { nowLocal, STAGE_PATH, STAGES, type Stage } from './utils';

type Mark = true | 'NA' | undefined;
type Member = { name: string; role: string };

const same = (a: string, b: string) => !!b && a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * The WHO surgical safety checklist (tablet-friendly): sign-in before induction (wristband scan, takes the patient
 * into the OT), time-out before incision, sign-out before the patient leaves (locked until closure; the count,
 * specimen and implant blockers are listed). A completed stage is read-only; corrections go in as addenda.
 */
export function WhoChecklist({ c }: { c: OtCase }) {
  const done = new Map(c.checklists.map((x) => [x.stage, x]));
  const current = STAGES.find((s) => !done.has(s));
  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap gap-2" aria-hidden>
        {STAGES.map((s, i) => (
          <StageChip key={s} stage={s} n={i + 1} done={done.has(s)} current={s === current} />
        ))}
      </ol>
      {STAGES.map((s) =>
        done.has(s) ? (
          <DoneStage key={s} c={c} stage={s} />
        ) : s === current ? (
          <OpenStage key={`${s}-${c.version}`} c={c} stage={s} />
        ) : null,
      )}
    </div>
  );
}

function StageChip({ stage, n, done, current }: { stage: Stage; n: number; done: boolean; current: boolean }) {
  const { t } = useTranslation();
  return (
    <li
      className={cn(
        'inline-flex min-h-11 items-center gap-2 rounded-full border-2 px-4 font-medium',
        done ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : current ? 'border-clinical' : 'border-input text-muted-foreground',
      )}
    >
      {done ? <CheckCircle2 className="size-5" /> : <span>{n}</span>}
      {t(`ot.who.stage.${stage}`)}
    </li>
  );
}

function DoneStage({ c, stage }: { c: OtCase; stage: Stage }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.checklist');
  const { busy, run } = useOtAction();
  const [text, setText] = useState('');
  const record = c.checklists.find((x) => x.stage === stage);
  if (!record) return null;
  const items = record.items as Record<string, unknown>;
  const addenda = c.addenda.filter((a) => a.record === 'CHECKLIST' && a.stage === stage);
  return (
    <section className="space-y-2 rounded-lg border border-emerald-600/40 p-4" aria-label={t(`ot.who.stage.${stage}`)}>
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <CheckCircle2 className="size-5 text-emerald-700" aria-hidden />
        {t(`ot.who.stage.${stage}`)}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t('ot.who.completedBy', { name: record.completedBy.name, at: formatDateTime(record.completedAt) })}
      </p>
      <ul className="grid gap-1 text-sm sm:grid-cols-2">
        {c.checklistItems[stage].map((i) => (
          <li key={i.key}>
            {items[i.key] === 'NA' ? '—' : '✓'} {t(`ot.who.items.${stage}.${i.key}`, { defaultValue: i.label })}
            {items[i.key] === 'NA' && ` (${t('ot.check.naShort')})`}
          </li>
        ))}
      </ul>
      <p className="text-sm">{t('ot.who.teamList', { team: record.team.map((m) => `${m.name} (${m.role})`).join(', ') })}</p>
      {addenda.length > 0 && (
        <ul className="space-y-1 border-t pt-2 text-sm" aria-label={t('ot.addenda.title')}>
          {addenda.map((a) => (
            <li key={a.id}>
              <span className="font-medium">{t('ot.addenda.item', { name: a.by.name, at: formatDateTime(a.at) })}</span>{' '}
              {a.text}
            </li>
          ))}
        </ul>
      )}
      {can && (
        <form
          className="flex flex-wrap items-end gap-2 border-t pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim().length < 3) return;
            void run(() => addOtChecklistAddendum(c.id, STAGE_PATH[stage], { text: text.trim() }), t('ot.addenda.saved')).then(
              (ok) => ok && setText(''),
            );
          }}
        >
          <Field className="min-w-64 flex-1">
            <FieldLabel htmlFor={`${id}-add`}>{t('ot.addenda.add')}</FieldLabel>
            <Input id={`${id}-add`} className="h-11" value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button type="submit" variant="outline" className="min-h-11" disabled={busy || text.trim().length < 3}>
            {t('ot.addenda.save')}
          </Button>
        </form>
      )}
    </section>
  );
}

function OpenStage({ c, stage }: { c: OtCase; stage: Stage }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.checklist');
  const { busy, run } = useOtAction();
  const defs = c.checklistItems[stage];
  const [items, setItems] = useState<Record<string, Mark>>({});
  const [team, setTeam] = useState<Member[]>(() => {
    const prev = c.checklists.at(-1)?.team;
    if (prev?.length) return prev.map((m) => ({ ...m }));
    return [
      { name: c.surgeon.name, role: t('ot.who.roles.surgeon') },
      { name: c.anaesthetist?.name ?? '', role: t('ot.who.roles.anaesthetist') },
      { name: '', role: t('ot.who.roles.nurse') },
    ];
  });
  const [scan, setScan] = useState('');
  const [scanState, setScanState] = useState<ScanState>(null);
  const [antibioticAt, setAntibioticAt] = useState('');
  const [emergencyReason, setEmergencyReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const lockedSignOut = stage === 'SIGN_OUT' && (!c.times.closure || c.signOutBlockers.length > 0);
  const needsOverride =
    stage === 'SIGN_IN' && !c.times.inOt && !c.readiness.ready && c.priority !== 'ELECTIVE';
  const blockedElective = stage === 'SIGN_IN' && !c.times.inOt && !c.readiness.ready && c.priority === 'ELECTIVE';
  const noSlot = stage === 'SIGN_IN' && !c.times.inOt && !['SCHEDULED', 'PRE_OP_READY'].includes(c.status);
  const disabled = !can || lockedSignOut || blockedElective || noSlot;
  const unanswered = defs.filter((d) => !items[d.key]);

  const onScan = (code: string) => {
    setScan(code);
    setScanState(
      same(code, c.patient.uhid) || same(code, c.ipNo)
        ? { tone: 'ok', message: t('ot.who.scanOk', { name: c.patient.fullName }) }
        : { tone: 'error', message: t('ot.who.scanWrong') },
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const members = team.filter((m) => m.name.trim() && m.role.trim());
    if (unanswered.length) return setError(t('ot.who.errors.unanswered', { count: unanswered.length }));
    if (members.length === 0) return setError(t('ot.who.errors.team'));
    if (stage === 'SIGN_IN' && !scan) return setError(t('ot.who.errors.scan'));
    if (stage === 'TIME_OUT' && items.antibioticGiven === true && !antibioticAt)
      return setError(t('ot.who.errors.antibiotic'));
    if (needsOverride && emergencyReason.trim().length < 3) return setError(t('ot.who.errors.override'));
    setError(null);
    const body: OtChecklistInput = {
      items: Object.fromEntries(Object.entries(items).filter(([, v]) => v)) as OtChecklistInput['items'],
      team: members.map((m) => ({ name: m.name.trim(), role: m.role.trim() })),
      ...(stage === 'SIGN_IN' ? { scan } : {}),
      ...(stage === 'TIME_OUT' && items.antibioticGiven === true && antibioticAt
        ? { antibioticGivenAt: new Date(antibioticAt).toISOString() }
        : {}),
      ...(needsOverride ? { emergencyReason: emergencyReason.trim() } : {}),
    };
    await run(
      () => completeOtChecklist(c.id, STAGE_PATH[stage], body),
      t('ot.who.saved', { stage: t(`ot.who.stage.${stage}`) }),
    );
  };

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="space-y-4 rounded-lg border-2 border-clinical/50 p-4"
      aria-label={t(`ot.who.stage.${stage}`)}
      noValidate
    >
      <div>
        <h2 className="text-xl font-semibold">{t(`ot.who.stage.${stage}`)}</h2>
        <p className="text-sm text-muted-foreground">{t(`ot.who.hint.${stage}`)}</p>
      </div>
      {noSlot && <p className="rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">{t('ot.who.noSlot')}</p>}
      {blockedElective && (
        <p role="alert" className="rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
          {t('ot.who.notReady', { items: c.readiness.missing.join('; ') })}
        </p>
      )}
      {lockedSignOut && (
        <div role="status" className="space-y-1 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-medium">
            <Lock className="size-4" aria-hidden />
            {t('ot.who.signOutLocked')}
          </p>
          <ul className="list-disc pl-5" aria-label={t('ot.who.blockers')}>
            {!c.times.closure && <li>{t('ot.who.closureFirst')}</li>}
            {c.signOutBlockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}
      {stage === 'SIGN_IN' && (
        <ScanInput
          label={t('ot.who.scan')}
          placeholder={t('ot.who.scanHint')}
          onScan={onScan}
          state={scanState}
          disabled={disabled}
          autoFocus
        />
      )}
      <div className="grid gap-2 lg:grid-cols-2">
        {defs.map((d) => (
          <MarkToggle
            key={d.key}
            label={t(`ot.who.items.${stage}.${d.key}`, { defaultValue: d.label })}
            value={items[d.key]}
            allowNa={d.allowNa}
            disabled={disabled}
            onChange={(m) => setItems((x) => ({ ...x, [d.key]: m }))}
          />
        ))}
      </div>
      {stage === 'TIME_OUT' && items.antibioticGiven === true && (
        <Field>
          <FieldLabel htmlFor={`${id}-ab`}>{t('ot.who.antibioticAt')}</FieldLabel>
          <div className="flex gap-2">
            <Input
              id={`${id}-ab`}
              type="datetime-local"
              className="h-11 max-w-60"
              value={antibioticAt}
              onChange={(e) => setAntibioticAt(e.target.value)}
            />
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setAntibioticAt(nowLocal())}>
              {t('ot.who.now')}
            </Button>
          </div>
        </Field>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">{t('ot.who.team')}</legend>
        {team.map((m, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <Input
              aria-label={t('ot.who.memberName', { n: i + 1 })}
              className="h-11 min-w-48 flex-1"
              value={m.name}
              disabled={disabled}
              onChange={(e) => setTeam((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))}
            />
            <Input
              aria-label={t('ot.who.memberRole', { n: i + 1 })}
              className="h-11 w-44"
              value={m.role}
              disabled={disabled}
              onChange={(e) => setTeam((x) => x.map((y, j) => (j === i ? { ...y, role: e.target.value } : y)))}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={t('ot.who.removeMember', { n: i + 1 })}
              disabled={disabled}
              onClick={() => setTeam((x) => x.filter((_, j) => j !== i))}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={disabled || team.length >= 20}
          onClick={() => setTeam((x) => [...x, { name: '', role: '' }])}
        >
          <Plus aria-hidden />
          {t('ot.who.addMember')}
        </Button>
      </fieldset>
      {needsOverride && (
        <Field>
          <FieldLabel htmlFor={`${id}-er`}>{t('ot.who.emergencyReason')}</FieldLabel>
          <p className="text-sm text-amber-800">{t('ot.who.notReady', { items: c.readiness.missing.join('; ') })}</p>
          <Textarea id={`${id}-er`} rows={2} value={emergencyReason} onChange={(e) => setEmergencyReason(e.target.value)} />
        </Field>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" className="h-14 w-full text-lg sm:w-auto sm:px-8" disabled={busy || disabled}>
        {busy ? t('common.saving') : t(`ot.who.complete.${stage}`)}
      </Button>
    </form>
  );
}
