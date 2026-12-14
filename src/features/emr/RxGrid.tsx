import { AlertTriangle, Star, Trash2 } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useFieldArray, useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useCreateEmrTemplate, useListEmrTemplates } from '@/api/generated/emr/emr';
import type { EmrRxSetContent, EmrRxWarning } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/features/patients/fields';
import { errorText } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import {
  addText,
  emrError,
  FREQUENCY_CHIPS,
  fromInput,
  HINDI_QUICK_WORDS,
  isComplete,
  newLine,
  ROUTES,
  TIMINGS,
  toInput,
  type ConsultValues,
} from './consult';
import { DrugSearch } from './DrugSearch';
import { NameDialog } from './NameDialog';

/**
 * The prescription: one row per drug. Enter moves to the next box (as at a billing counter); after the last box of
 * the last line it goes back to the drug search for the next drug. Favourites are the doctor's saved sets
 * (RX_SET templates): one click adds the whole set.
 */
export function RxGrid({
  form,
  readOnly,
  warnings,
  warnedLines,
  onLinesAdded,
}: {
  form: UseFormReturn<ConsultValues>;
  readOnly: boolean;
  warnings: EmrRxWarning[];
  /** form line index → the warnings that name it */
  warnedLines: Map<number, EmrRxWarning[]>;
  /** lines came from a favourite: save now, so the API gives their names */
  onLinesAdded: () => void;
}) {
  const { t } = useTranslation();
  const { control, register, setValue, getValues, formState } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const items = useWatch({ control, name: 'items' });
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState(false);
  const favourites = useListEmrTemplates({ type: 'RX_SET' }, { query: { staleTime: 60_000 } });
  const createFavourite = useCreateEmrTemplate();

  const focusLine = (index: number) =>
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLInputElement>(`[data-line="${index}"] [data-cell="dose"]`)?.focus(),
    );
  const add = (line: ReturnType<typeof newLine>) => {
    if (fields.length >= 30) {
      toast.error(t('emr.rx.tooMany'));
      return;
    }
    append(line, { shouldFocus: false });
    focusLine(fields.length);
  };

  // Enter: next box; the last box: back to the drug search
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.target as HTMLElement;
    if (!target.dataset.cell) return;
    e.preventDefault();
    const cells = Array.from(grid.current?.querySelectorAll<HTMLElement>('[data-cell]') ?? []);
    const next = cells[cells.indexOf(target) + 1];
    (next ?? search.current)?.focus();
  };

  const complete = (items ?? []).filter(isComplete);
  const saveFavourite = (name: string) => {
    const content: EmrRxSetContent = { items: complete.map(toInput) };
    createFavourite.mutate(
      { data: { type: 'RX_SET', name, content } },
      {
        onSuccess: () => {
          toast.success(t('emr.rx.favouriteSaved', { name }));
          setNaming(false);
          void favourites.refetch();
        },
        onError: (err) => toast.error(emrError(t, err)),
      },
    );
  };

  const lineError = (i: number, field: string) =>
    (formState.errors.items?.[i] as Record<string, { message?: string }> | undefined)?.[field]?.message;

  return (
    <section aria-labelledby="rx-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="rx-title" className="text-lg font-semibold">
          {t('emr.rx.title')}
        </h2>
        {!readOnly && (
          <div className="flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" className="min-h-11">
                  <Star aria-hidden />
                  {t('emr.rx.favourites')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(favourites.data?.items ?? []).map((f) => (
                  <DropdownMenuItem
                    key={f.id}
                    onSelect={() => {
                      const set = f.content as EmrRxSetContent;
                      const room = 30 - getValues('items').length;
                      set.items.slice(0, room).forEach((i) => append(fromInput(i), { shouldFocus: false }));
                      onLinesAdded();
                    }}
                  >
                    {f.name}
                  </DropdownMenuItem>
                ))}
                {favourites.data?.items.length === 0 && (
                  <DropdownMenuItem disabled>{t('emr.rx.noFavourites')}</DropdownMenuItem>
                )}
                <Can permission="emr.write">
                  <DropdownMenuItem disabled={complete.length === 0} onSelect={() => setNaming(true)}>
                    {t('emr.rx.saveFavourite')}
                  </DropdownMenuItem>
                </Can>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {warnings.length > 0 && (
        <ul
          className="space-y-1 rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900"
          role="status"
        >
          {warnings.map((w, i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t(`emr.rx.warning.${w.type}`, { lines: w.lineNos.join(', '), alert: w.alertText ?? '' })}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <DrugSearch
          ref={search}
          onPick={(d) =>
            add(
              newLine({
                stockItemId: d.id,
                drugName: [d.name, d.strength].filter(Boolean).join(' '),
                genericName: d.genericName ?? '',
                schedule: d.schedule,
              }),
            )
          }
          onGeneric={(name) => add(newLine({ drugName: name, genericName: name }))}
        />
      )}

      {fields.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {t('emr.rx.empty')}
        </p>
      ) : (
        <div ref={grid} onKeyDown={onKeyDown} className="space-y-2">
          {fields.map((field, i) => {
            const line = items?.[i];
            const warned = warnedLines.get(i);
            const n = i + 1;
            return (
              <div
                key={field.id}
                data-line={i}
                className={cn(
                  'space-y-2 rounded-md border p-3',
                  warned && 'border-amber-400 bg-amber-50/60',
                  lineError(i, 'drugName') && 'border-destructive',
                )}
              >
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono text-sm text-muted-foreground">{n}.</span>
                  <span className="font-medium">{line?.drugName || t('emr.rx.unnamed')}</span>
                  {line?.genericName && line.genericName !== line.drugName && (
                    <span className="text-sm text-muted-foreground">{line.genericName}</span>
                  )}
                  {line?.schedule && line.schedule !== 'NONE' && (
                    <span className="text-xs font-semibold text-pharmacy">{line.schedule}</span>
                  )}
                  {warned && (
                    <AlertTriangle className="size-4 text-amber-600" aria-label={t('emr.rx.lineWarned')} />
                  )}
                  {!readOnly && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="ml-auto size-11"
                      aria-label={t('emr.rx.remove', { n })}
                      onClick={() => remove(i)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </div>
                {lineError(i, 'drugName') && (
                  <p className="text-sm text-destructive">{errorText(lineError(i, 'drugName'))}</p>
                )}
                <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1.2fr_0.6fr_1fr]">
                  <Cell label={t('emr.rx.dose')} error={lineError(i, 'dose')}>
                    <Input
                      data-cell="dose"
                      aria-label={t('emr.rx.doseOf', { n })}
                      placeholder={t('emr.rx.dosePlaceholder')}
                      readOnly={readOnly}
                      aria-invalid={!!lineError(i, 'dose')}
                      {...register(`items.${i}.dose`)}
                    />
                  </Cell>
                  <Cell label={t('emr.rx.frequency')} error={lineError(i, 'frequency')}>
                    <Input
                      data-cell="frequency"
                      aria-label={t('emr.rx.frequencyOf', { n })}
                      placeholder="1-0-1"
                      readOnly={readOnly}
                      aria-invalid={!!lineError(i, 'frequency')}
                      {...register(`items.${i}.frequency`)}
                    />
                  </Cell>
                  <Cell label={t('emr.rx.timing')}>
                    <NativeSelect
                      data-cell="timing"
                      aria-label={t('emr.rx.timingOf', { n })}
                      disabled={readOnly}
                      options={TIMINGS.map((v) => [v, t(`emr.timing.${v}`)])}
                      {...register(`items.${i}.timing`)}
                    />
                  </Cell>
                  <Cell label={t('emr.rx.days')} error={lineError(i, 'durationDays')}>
                    <Input
                      data-cell="days"
                      inputMode="numeric"
                      aria-label={t('emr.rx.daysOf', { n })}
                      readOnly={readOnly}
                      aria-invalid={!!lineError(i, 'durationDays')}
                      {...register(`items.${i}.durationDays`)}
                    />
                  </Cell>
                  <Cell label={t('emr.rx.route')}>
                    <NativeSelect
                      data-cell="route"
                      aria-label={t('emr.rx.routeOf', { n })}
                      disabled={readOnly}
                      options={ROUTES.map((v) => [v, t(`emr.route.${v}`)])}
                      {...register(`items.${i}.route`)}
                    />
                  </Cell>
                </div>
                {!readOnly && (
                  <Chips
                    label={t('emr.rx.frequencyChips', { n })}
                    words={FREQUENCY_CHIPS}
                    onPick={(w) => setValue(`items.${i}.frequency`, w, { shouldDirty: true })}
                  />
                )}
                <div className="grid gap-2 md:grid-cols-2">
                  <Input
                    data-cell="instructionsEn"
                    aria-label={t('emr.rx.instructionsEnOf', { n })}
                    placeholder={t('emr.rx.instructionsEn')}
                    readOnly={readOnly}
                    {...register(`items.${i}.instructionsEn`)}
                  />
                  <div className="space-y-1">
                    <Input
                      data-cell="instructionsHi"
                      lang="hi"
                      aria-label={t('emr.rx.instructionsHiOf', { n })}
                      placeholder={t('emr.rx.instructionsHi')}
                      readOnly={readOnly}
                      {...register(`items.${i}.instructionsHi`)}
                    />
                    {!readOnly && (
                      <Chips
                        label={t('emr.rx.hindiWords', { n })}
                        words={HINDI_QUICK_WORDS}
                        onPick={(w) =>
                          setValue(
                            `items.${i}.instructionsHi`,
                            addText(getValues(`items.${i}.instructionsHi`), w, ' '),
                            { shouldDirty: true },
                          )
                        }
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <NameDialog
        open={naming}
        onOpenChange={setNaming}
        title={t('emr.rx.saveFavourite')}
        pending={createFavourite.isPending}
        onConfirm={saveFavourite}
      />
    </section>
  );
}

function Cell({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <span className="text-xs text-muted-foreground" aria-hidden>
        {label}
      </span>
      {children}
      {error && <p className="text-xs text-destructive">{errorText(error)}</p>}
    </div>
  );
}

/** One-tap words; they are skipped by Tab, so the keyboard path stays short. */
export function Chips({
  label,
  words,
  onPick,
}: {
  label: string;
  words: readonly string[];
  onPick: (word: string) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {words.map((w) => (
        <button
          key={w}
          type="button"
          tabIndex={-1}
          onClick={() => onPick(w)}
          className="min-h-9 rounded-full border px-3 text-sm hover:bg-muted"
        >
          {w}
        </button>
      ))}
    </div>
  );
}
