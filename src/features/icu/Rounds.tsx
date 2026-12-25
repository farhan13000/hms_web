import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { saveIcuBundle, saveIcuGoals, saveIcuSofa, useGetIcuSofa } from '@/api/generated/icu/icu';
import type { IcuStay } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useIcuAction } from './useIcuAction';
import { BUNDLES, bundleCompliant, bundleProblems, SOFA_PARTS, type BundleName } from './utils';

/** Rounds (BR-16): the SOFA score of the last 24 h, today's daily goals, and the bundles of the devices that are in. */
export function Rounds({ stay }: { stay: IcuStay }) {
  const has = usePermissions();
  const canRound = has('icu.rounds') && !stay.closedAt;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <SofaPanel stay={stay} canRound={canRound} />
      <div className="space-y-4">
        <GoalsPanel stay={stay} canRound={canRound} />
        <BundlesPanel stay={stay} canRound={canRound} />
      </div>
    </div>
  );
}

function SofaPanel({ stay, canRound }: { stay: IcuStay; canRound: boolean }) {
  const { t } = useTranslation();
  const sofa = useGetIcuSofa(stay.id);
  const { busy, run } = useIcuAction();
  return (
    <section className="space-y-3 rounded-lg border p-3" aria-label={t('icu.sofa.title')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t('icu.sofa.title')}</h3>
        {canRound && (
          <Button
            className="min-h-11"
            disabled={busy || !sofa.data}
            onClick={() => void run(() => saveIcuSofa(stay.id), t('icu.sofa.saved'))}
          >
            {t('icu.sofa.save')}
          </Button>
        )}
      </div>
      {sofa.isError ? (
        <ErrorState error={sofa.error} onRetry={() => void sofa.refetch()} />
      ) : !sofa.data ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          <p className="text-3xl font-bold tabular-nums" data-testid="sofa-total">
            {sofa.data.total}
            {!sofa.data.complete && (
              <span className="ml-2 text-base font-normal text-amber-800">{t('icu.sofa.partial')}</span>
            )}
          </p>
          <table className="w-full text-sm" aria-label={t('icu.sofa.parts')}>
            <tbody>
              {SOFA_PARTS.map((p) => (
                <tr key={p} className="border-t">
                  <th scope="row" className="py-1 text-left font-normal">
                    {t(`icu.sofa.part.${p}`)}
                  </th>
                  <td className="py-1 text-right font-semibold tabular-nums">
                    {sofa.data.parts[p] ?? <span className="font-normal text-amber-800">{t('icu.sofa.missing')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {sofa.data.missing.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('icu.sofa.missingHelp', { parts: sofa.data.missing.map((m) => t(`icu.sofa.part.${m}`)).join(', ') })}
            </p>
          )}
        </>
      )}
      {stay.scores.length > 0 && (
        <div>
          <h4 className="mb-1 text-sm font-medium">{t('icu.sofa.history')}</h4>
          <ul className="space-y-1 text-sm">
            {stay.scores.slice(0, 7).map((s) => (
              <li key={s.id}>
                <strong className="tabular-nums">{s.total}</strong> · {formatDateTime(s.at)} · {s.by.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function GoalsPanel({ stay, canRound }: { stay: IcuStay; canRound: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const saved = stay.today.goals;
  const [goals, setGoals] = useState<Record<string, boolean>>(() => ({ ...(saved?.goals ?? {}) }));
  const [targets, setTargets] = useState(saved?.targets ?? '');
  const { busy, run } = useIcuAction();
  const save = () =>
    void run(
      () => saveIcuGoals(stay.id, { goals, targets: targets.trim() }),
      t('icu.goals.saved'),
    );
  return (
    <section className="space-y-3 rounded-lg border p-3" aria-label={t('icu.goals.title')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t('icu.goals.title')}</h3>
        {saved && (
          <span className="text-sm text-muted-foreground">
            {t('icu.goals.savedBy', { name: saved.by.name, at: formatDateTime(saved.at) })}
          </span>
        )}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {stay.goalItems.map((g) => (
          <li key={g.key} className="flex min-h-11 items-center gap-2">
            <Checkbox
              id={`${id}-${g.key}`}
              checked={!!goals[g.key]}
              disabled={!canRound}
              onCheckedChange={(v) => setGoals((s) => ({ ...s, [g.key]: v === true }))}
            />
            <label htmlFor={`${id}-${g.key}`}>{t(`icu.goals.item.${g.key}`, { defaultValue: g.label })}</label>
          </li>
        ))}
      </ul>
      <Field>
        <FieldLabel htmlFor={`${id}-t`}>{t('icu.goals.targets')}</FieldLabel>
        <Textarea
          id={`${id}-t`}
          maxLength={1000}
          rows={2}
          value={targets}
          disabled={!canRound}
          onChange={(e) => setTargets(e.target.value)}
        />
      </Field>
      {canRound && (
        <Button className="min-h-11" disabled={busy} onClick={save}>
          {t('icu.goals.save')}
        </Button>
      )}
    </section>
  );
}

function BundlesPanel({ stay, canRound }: { stay: IcuStay; canRound: boolean }) {
  const { t } = useTranslation();
  const due = stay.today.bundles.filter((b) => b.due || b.done);
  return (
    <section className="space-y-3 rounded-lg border p-3" aria-label={t('icu.bundles.title')}>
      <h3 className="font-semibold">{t('icu.bundles.title')}</h3>
      {due.length === 0 && <p className="text-sm text-muted-foreground">{t('icu.bundles.none')}</p>}
      {BUNDLES.filter((b) => due.some((d) => d.bundle === b)).map((b) => (
        <BundleForm key={b} stay={stay} bundle={b} canRound={canRound} />
      ))}
    </section>
  );
}

const ANSWERS = [
  ['yes', true],
  ['no', false],
  ['na', 'NA'],
] as const;

function BundleForm({ stay, bundle, canRound }: { stay: IcuStay; bundle: BundleName; canRound: boolean }) {
  const { t } = useTranslation();
  const defs = stay.bundleItems[bundle] ?? [];
  const status = stay.today.bundles.find((b) => b.bundle === bundle);
  const [items, setItems] = useState<Record<string, boolean | 'NA' | undefined>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const { busy, run } = useIcuAction();
  const save = async () => {
    const problems = bundleProblems(defs, items);
    setMissing(problems);
    if (problems.length) return toast.error(t('icu.bundles.answerAll'));
    const answers = Object.fromEntries(Object.entries(items).filter(([, v]) => v !== undefined)) as Record<
      string,
      boolean | 'NA'
    >;
    if (await run(() => saveIcuBundle(stay.id, { bundle, items: answers }), t('icu.bundles.saved', { bundle }))) {
      setItems({});
    }
  };
  return (
    <fieldset className="space-y-2 rounded-md border p-2" data-testid={`bundle-${bundle}`}>
      <legend className="flex items-center gap-2 px-1 font-medium">
        {t(`icu.bundles.name.${bundle}`)}
        {status?.done ? (
          <StatusBadge tone={status.compliant ? 'success' : 'warning'}>
            {status.compliant ? t('icu.bundles.compliant') : t('icu.bundles.notCompliant')}
          </StatusBadge>
        ) : (
          <StatusBadge tone="warning">{t('icu.bundles.due')}</StatusBadge>
        )}
      </legend>
      {canRound && (
        <>
          <ul className="space-y-1">
            {defs.map((d) => (
              <li key={d.key} className="flex flex-wrap items-center gap-2">
                <span className={cn('min-w-48 flex-1 text-sm', missing.includes(d.key) && 'font-semibold text-red-700')}>
                  {t(`icu.bundles.item.${d.key}`, { defaultValue: d.label })}
                </span>
                <span className="flex gap-1" role="radiogroup" aria-label={t(`icu.bundles.item.${d.key}`, { defaultValue: d.label })}>
                  {ANSWERS.filter(([, v]) => v !== 'NA' || d.allowNa).map(([k, v]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={items[d.key] === v}
                      className={cn(
                        'min-h-11 min-w-14 rounded-md border px-2 text-sm',
                        items[d.key] === v ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                      )}
                      onClick={() => setItems((s) => ({ ...s, [d.key]: v }))}
                    >
                      {t(`icu.bundles.answer.${k}`)}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <Button className="min-h-11" disabled={busy} onClick={() => void save()}>
              {t('icu.bundles.save')}
            </Button>
            {Object.keys(items).length === defs.length && (
              <span className="text-sm">
                {bundleCompliant(items) ? t('icu.bundles.willComply') : t('icu.bundles.willNotComply')}
              </span>
            )}
          </div>
        </>
      )}
    </fieldset>
  );
}
