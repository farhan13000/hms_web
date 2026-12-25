import { AlertTriangle, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  addOtAnaesthesiaAddendum,
  addOtAnaesthesiaEntries,
  addOtNote,
  addOtSpecimen,
  saveOtCounts,
  signOtAnaesthesia,
} from '@/api/generated/ot/ot';
import type { OtAnaesthesiaInputEntriesItem, OtCase, OtCountsInputLinesItem } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useOtAction } from './useOtAction';
import { COUNT_KINDS, hhmm, num, QUICK_DRUGS } from './utils';

const ENTRY_KINDS = ['DRUG', 'VITALS', 'AIRWAY', 'FLUID', 'BLOOD', 'LOSS', 'EVENT'] as const;
type EntryKind = (typeof ENTRY_KINDS)[number];

/** One line of the record in plain words ("Propofol 100 mg IV", "HR 80 · BP 120/80 · SpO2 99"). */
function entryText(kind: string, d: Record<string, unknown>): string {
  const s = (k: string) => (d[k] === undefined || d[k] === null ? '' : String(d[k]));
  switch (kind) {
    case 'DRUG':
      return `${s('drug')} ${s('dose')} ${s('unit')} ${s('route')}`;
    case 'VITALS':
      return [
        s('hr') && `HR ${s('hr')}`,
        s('sbp') && `BP ${s('sbp')}/${s('dbp')}`,
        s('spo2') && `SpO2 ${s('spo2')}`,
        s('etco2') && `EtCO2 ${s('etco2')}`,
        s('temp') && `T ${s('temp')}`,
      ]
        .filter(Boolean)
        .join(' · ');
    case 'AIRWAY':
      return [s('device'), s('size'), s('grade') && `CL ${s('grade')}`].filter(Boolean).join(' · ');
    case 'FLUID':
    case 'BLOOD':
      return `${s('name')} ${s('volumeMl')} ml`;
    case 'LOSS':
      return `${s('kind')} ${s('volumeMl')} ml`;
    default:
      return [s('event'), s('action')].filter(Boolean).join(' → ');
  }
}

/**
 * Anaesthesia record (ot.anaesthesia): one-tap common drugs, then vitals, airway, fluids, blood, losses and events
 * as time-stamped lines. Signed once the patient is out of the OT; after that, only addenda.
 */
export function AnaesthesiaPanel({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.anaesthesia');
  const { busy, run } = useOtAction();
  const [kind, setKind] = useState<EntryKind>('VITALS');
  const [f, setF] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [confirmSign, setConfirmSign] = useState(false);
  const [addendum, setAddendum] = useState('');
  const signed = !!c.anaesthesia.signedAt;
  const open = ['IN_OT', 'PACU'].includes(c.status) && !signed;
  const field = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const add = (entry: OtAnaesthesiaInputEntriesItem, done?: string) =>
    run(() => addOtAnaesthesiaEntries(c.id, { entries: [entry] }), done ?? t('ot.anaes.added'));

  /** The typed form as one entry, or a message saying what is missing. */
  const build = (): OtAnaesthesiaInputEntriesItem | string => {
    const n = (k: string) => num(f[k] ?? '');
    const txt = (k: string) => (f[k] ?? '').trim();
    switch (kind) {
      case 'DRUG': {
        const dose = n('dose');
        if (!txt('drug') || dose === undefined || !txt('unit') || !txt('route')) return t('ot.anaes.errors.drug');
        return { kind, data: { drug: txt('drug'), dose, unit: txt('unit'), route: txt('route') } };
      }
      case 'VITALS': {
        const data = Object.fromEntries(
          (['hr', 'sbp', 'dbp', 'spo2', 'etco2', 'temp'] as const).flatMap((k) => (n(k) === undefined ? [] : [[k, n(k)]])),
        );
        if (Object.keys(data).length === 0) return t('ot.anaes.errors.vitals');
        return { kind, data };
      }
      case 'AIRWAY':
        if (!txt('device')) return t('ot.anaes.errors.airway');
        return { kind, data: { device: txt('device'), size: txt('size') || null, grade: txt('grade') || null } };
      case 'FLUID':
      case 'BLOOD': {
        const volumeMl = n('volumeMl');
        if (!txt('name') || volumeMl === undefined) return t('ot.anaes.errors.volume');
        return { kind, data: { name: txt('name'), volumeMl } };
      }
      case 'LOSS': {
        const volumeMl = n('volumeMl');
        if (!txt('lossKind') || volumeMl === undefined) return t('ot.anaes.errors.volume');
        return { kind, data: { kind: txt('lossKind'), volumeMl } };
      }
      case 'EVENT':
        if (!txt('event')) return t('ot.anaes.errors.event');
        return { kind, data: { event: txt('event'), ...(txt('action') ? { action: txt('action') } : {}) } };
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entry = build();
    if (typeof entry === 'string') return setError(entry);
    setError(null);
    if (await add(entry)) setF({});
  };

  const input = (k: string, label: string, numeric = false) => (
    <Field className="w-32 grow">
      <FieldLabel htmlFor={`${id}-${k}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${k}`}
        className="h-11"
        inputMode={numeric ? 'decimal' : undefined}
        value={f[k] ?? ''}
        onChange={field(k)}
      />
    </Field>
  );

  const entries = [...c.anaesthesia.entries].sort((a, b) => a.at.localeCompare(b.at));
  const addenda = c.addenda.filter((a) => a.record === 'ANAESTHESIA');

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_24rem]">
      <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.anaes.title')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('ot.anaes.title')}</h2>
          {signed ? (
            <span className="text-sm text-emerald-800">
              {t('ot.anaes.signedBy', {
                name: c.anaesthesia.signedBy?.name ?? '',
                at: formatDateTime(c.anaesthesia.signedAt ?? ''),
              })}
            </span>
          ) : (
            can &&
            c.times.out && (
              <Button type="button" className="min-h-11" disabled={busy || entries.length === 0} onClick={() => setConfirmSign(true)}>
                {t('ot.anaes.sign')}
              </Button>
            )
          )}
        </div>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('ot.anaes.empty')}</p>
        ) : (
          <ol className="divide-y text-sm">
            {entries.map((e) => (
              <li key={e.id} className="flex gap-3 py-1.5">
                <span className="w-12 shrink-0 font-mono tabular-nums">{hhmm(e.at)}</span>
                <span className="w-20 shrink-0 font-medium">{t(`ot.anaes.kind.${e.kind}`)}</span>
                <span className="flex-1">{entryText(e.kind, e.data)}</span>
                <span className="text-muted-foreground">{e.by.name}</span>
              </li>
            ))}
          </ol>
        )}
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
        {signed && can && (
          <form
            className="flex flex-wrap items-end gap-2 border-t pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (addendum.trim().length < 3) return;
              void run(() => addOtAnaesthesiaAddendum(c.id, { text: addendum.trim() }), t('ot.addenda.saved')).then(
                (ok) => ok && setAddendum(''),
              );
            }}
          >
            <Field className="min-w-64 flex-1">
              <FieldLabel htmlFor={`${id}-add`}>{t('ot.addenda.add')}</FieldLabel>
              <Input id={`${id}-add`} className="h-11" value={addendum} onChange={(e) => setAddendum(e.target.value)} />
            </Field>
            <Button type="submit" variant="outline" className="min-h-11" disabled={busy || addendum.trim().length < 3}>
              {t('ot.addenda.save')}
            </Button>
          </form>
        )}
      </section>

      {can && open && (
        <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.anaes.add')}>
          <h3 className="font-semibold">{t('ot.anaes.quick')}</h3>
          <div className="flex flex-wrap gap-2">
            {QUICK_DRUGS.map((d) => (
              <Button
                key={d.drug}
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => void add({ kind: 'DRUG', data: { ...d } }, t('ot.anaes.drugGiven', { drug: d.drug }))}
              >
                {d.drug} {d.dose} {d.unit}
              </Button>
            ))}
          </div>
          <form onSubmit={(e) => void submit(e)} className="space-y-3 border-t pt-3" noValidate>
            <Field>
              <FieldLabel htmlFor={`${id}-kind`}>{t('ot.anaes.entryKind')}</FieldLabel>
              <NativeSelect
                id={`${id}-kind`}
                value={kind}
                options={ENTRY_KINDS.map((k) => [k, t(`ot.anaes.kind.${k}`)])}
                onChange={(e) => {
                  setKind(e.target.value as EntryKind);
                  setF({});
                  setError(null);
                }}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              {kind === 'DRUG' && (
                <>
                  {input('drug', t('ot.anaes.f.drug'))}
                  {input('dose', t('ot.anaes.f.dose'), true)}
                  {input('unit', t('ot.anaes.f.unit'))}
                  {input('route', t('ot.anaes.f.route'))}
                </>
              )}
              {kind === 'VITALS' && (
                <>
                  {input('hr', t('ot.anaes.f.hr'), true)}
                  {input('sbp', t('ot.anaes.f.sbp'), true)}
                  {input('dbp', t('ot.anaes.f.dbp'), true)}
                  {input('spo2', t('ot.anaes.f.spo2'), true)}
                  {input('etco2', t('ot.anaes.f.etco2'), true)}
                  {input('temp', t('ot.anaes.f.temp'), true)}
                </>
              )}
              {kind === 'AIRWAY' && (
                <>
                  {input('device', t('ot.anaes.f.device'))}
                  {input('size', t('ot.anaes.f.size'))}
                  {input('grade', t('ot.anaes.f.grade'))}
                </>
              )}
              {(kind === 'FLUID' || kind === 'BLOOD') && (
                <>
                  {input('name', t('ot.anaes.f.name'))}
                  {input('volumeMl', t('ot.anaes.f.volumeMl'), true)}
                </>
              )}
              {kind === 'LOSS' && (
                <>
                  {input('lossKind', t('ot.anaes.f.lossKind'))}
                  {input('volumeMl', t('ot.anaes.f.volumeMl'), true)}
                </>
              )}
              {kind === 'EVENT' && (
                <>
                  {input('event', t('ot.anaes.f.event'))}
                  {input('action', t('ot.anaes.f.action'))}
                </>
              )}
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="min-h-11" disabled={busy}>
              <Plus aria-hidden />
              {t('ot.anaes.addEntry')}
            </Button>
          </form>
        </section>
      )}
      <ConfirmDialog
        open={confirmSign}
        onOpenChange={setConfirmSign}
        title={t('ot.anaes.signTitle')}
        description={t('ot.anaes.signText')}
        confirmLabel={t('ot.anaes.sign')}
        pending={busy}
        onConfirm={() => {
          void run(() => signOtAnaesthesia(c.id), t('ot.anaes.signed')).then(() => setConfirmSign(false));
        }}
      />
    </div>
  );
}

type CountRow = { kind: string; item: string; start: string; added: string; final: string };

/** Counts (swabs, needles, instruments), specimens and nurse's notes (ot.nursing / ot.notes.write). */
export function NursingPanel({ c }: { c: OtCase }) {
  return (
    <div className="space-y-4">
      <CountsSection c={c} key={`counts-${c.version}`} />
      <div className="grid gap-4 lg:grid-cols-2">
        <SpecimensSection c={c} />
        <NotesSection c={c} />
      </div>
    </div>
  );
}

function CountsSection({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const can = usePermission('ot.nursing');
  const { busy, run } = useOtAction();
  const closed = c.checklists.some((x) => x.stage === 'SIGN_OUT') || !['IN_OT', 'SCHEDULED', 'PRE_OP_READY'].includes(c.status);
  const [rows, setRows] = useState<CountRow[]>(() =>
    c.counts.length
      ? c.counts.map((x) => ({
          kind: x.kind,
          item: x.item,
          start: String(x.startQty),
          added: String(x.addedQty),
          final: x.finalQty === null ? '' : String(x.finalQty),
        }))
      : [{ kind: 'SWAB', item: '', start: '', added: '0', final: '' }],
  );
  const [error, setError] = useState<string | null>(null);
  const edit = (i: number, k: keyof CountRow) => (e: { target: { value: string } }) =>
    setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)));
  /** Final count differs from start + added: shown red at once, before saving. */
  const mismatch = (r: CountRow) => {
    const s = num(r.start);
    const a = num(r.added) ?? 0;
    const f = num(r.final);
    return s !== undefined && f !== undefined && f !== s + a;
  };
  const disabled = !can || closed;

  const save = async () => {
    const lines: OtCountsInputLinesItem[] = [];
    for (const r of rows.filter((x) => x.item.trim())) {
      const start = num(r.start);
      if (start === undefined || start < 0) return setError(t('ot.counts.errors.start', { item: r.item }));
      const final = num(r.final);
      lines.push({
        kind: r.kind as OtCountsInputLinesItem['kind'],
        item: r.item.trim(),
        startQty: Math.round(start),
        addedQty: Math.round(num(r.added) ?? 0),
        finalQty: final === undefined ? null : Math.round(final),
      });
    }
    if (lines.length === 0) return setError(t('ot.counts.errors.empty'));
    setError(null);
    await run(() => saveOtCounts(c.id, { lines }), t('ot.counts.saved'));
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.counts.title')}>
      <h2 className="text-lg font-semibold">{t('ot.counts.title')}</h2>
      {c.countMismatches.length > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('ot.counts.mismatch', {
            items: c.countMismatches.map((m) => `${m.item} (${m.final ?? '—'} / ${m.expected})`).join(', '),
          })}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('ot.counts.kind')}</TableHead>
            <TableHead>{t('ot.counts.item')}</TableHead>
            <TableHead>{t('ot.counts.start')}</TableHead>
            <TableHead>{t('ot.counts.added')}</TableHead>
            <TableHead>{t('ot.counts.final')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => {
            const bad = mismatch(r);
            return (
              <TableRow key={i} className={cn(bad && 'bg-red-50')} data-mismatch={bad || undefined}>
                <TableCell>
                  <NativeSelect
                    aria-label={t('ot.counts.kindN', { n: i + 1 })}
                    value={r.kind}
                    disabled={disabled}
                    options={COUNT_KINDS.map((k) => [k, t(`ot.counts.kinds.${k}`)])}
                    onChange={edit(i, 'kind')}
                  />
                </TableCell>
                <TableCell>
                  <Input
                    aria-label={t('ot.counts.itemN', { n: i + 1 })}
                    className="h-11 min-w-40"
                    value={r.item}
                    disabled={disabled}
                    onChange={edit(i, 'item')}
                  />
                </TableCell>
                {(['start', 'added', 'final'] as const).map((k) => (
                  <TableCell key={k}>
                    <Input
                      aria-label={t(`ot.counts.${k}N`, { n: i + 1 })}
                      inputMode="numeric"
                      className={cn('h-11 w-20', k === 'final' && bad && 'border-red-600 ring-2 ring-red-600/30')}
                      value={r[k]}
                      disabled={disabled}
                      onChange={edit(i, k)}
                    />
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setRows((x) => [...x, { kind: 'SWAB', item: '', start: '', added: '0', final: '' }])}
          >
            <Plus aria-hidden />
            {t('ot.counts.addRow')}
          </Button>
          <Button type="button" className="min-h-11" disabled={busy} onClick={() => void save()}>
            {busy ? t('common.saving') : t('ot.counts.save')}
          </Button>
        </div>
      )}
    </section>
  );
}

function SpecimensSection({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.nursing');
  const { busy, run } = useOtAction();
  const [v, setV] = useState({ description: '', site: '', histopathology: true, labelled: false });
  const open = c.status === 'IN_OT' && !c.checklists.some((x) => x.stage === 'SIGN_OUT');
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.specimens.title')}>
      <h2 className="text-lg font-semibold">{t('ot.specimens.title')}</h2>
      {c.specimens.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ot.specimens.none')}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {c.specimens.map((s) => (
            <li key={s.id} className={cn(!s.labelled && 'text-red-800')}>
              <span className="font-medium">{s.description}</span>
              {s.site ? ` · ${s.site}` : ''}
              {s.histopathology ? ` · ${t('ot.specimens.hpe')}` : ''}
              {' · '}
              {s.labelled ? t('ot.specimens.labelled') : t('ot.specimens.unlabelled')}
            </li>
          ))}
        </ul>
      )}
      {can && open && (
        <form
          className="space-y-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!v.description.trim()) return;
            void run(
              () =>
                addOtSpecimen(c.id, {
                  description: v.description.trim(),
                  site: v.site.trim() || null,
                  histopathology: v.histopathology,
                  labelled: v.labelled,
                }),
              t('ot.specimens.saved'),
            ).then((ok) => ok && setV({ description: '', site: '', histopathology: true, labelled: false }));
          }}
        >
          <div className="flex flex-wrap gap-2">
            <Field className="min-w-48 flex-1">
              <FieldLabel htmlFor={`${id}-d`}>{t('ot.specimens.description')}</FieldLabel>
              <Input id={`${id}-d`} className="h-11" value={v.description} onChange={(e) => setV((x) => ({ ...x, description: e.target.value }))} />
            </Field>
            <Field className="w-40">
              <FieldLabel htmlFor={`${id}-s`}>{t('ot.specimens.site')}</FieldLabel>
              <Input id={`${id}-s`} className="h-11" value={v.site} onChange={(e) => setV((x) => ({ ...x, site: e.target.value }))} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-11 items-center gap-2">
              <Checkbox checked={v.histopathology} onCheckedChange={(x) => setV((s) => ({ ...s, histopathology: x === true }))} />
              {t('ot.specimens.hpe')}
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <Checkbox checked={v.labelled} onCheckedChange={(x) => setV((s) => ({ ...s, labelled: x === true }))} />
              {t('ot.specimens.labelled')}
            </label>
          </div>
          <Button type="submit" variant="outline" className="min-h-11" disabled={busy || !v.description.trim()}>
            {t('ot.specimens.add')}
          </Button>
        </form>
      )}
    </section>
  );
}

function NotesSection({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.notes.write');
  const { busy, run } = useOtAction();
  const [text, setText] = useState('');
  const open = ['IN_OT', 'PACU'].includes(c.status);
  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.notes.title')}>
      <h2 className="text-lg font-semibold">{t('ot.notes.title')}</h2>
      {c.notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ot.notes.none')}</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {c.notes.map((n) => (
            <li key={n.id}>
              <span className="text-muted-foreground">
                {formatDateTime(n.at)} · {n.by.name}
              </span>
              <p className="whitespace-pre-wrap">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
      {can && open && (
        <form
          className="space-y-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            void run(() => addOtNote(c.id, { text: text.trim() }), t('ot.notes.saved')).then((ok) => ok && setText(''));
          }}
        >
          <Field>
            <FieldLabel htmlFor={`${id}-n`}>{t('ot.notes.add')}</FieldLabel>
            <Textarea id={`${id}-n`} rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Button type="submit" variant="outline" className="min-h-11" disabled={busy || !text.trim()}>
            {t('ot.notes.save')}
          </Button>
        </form>
      )}
    </section>
  );
}
