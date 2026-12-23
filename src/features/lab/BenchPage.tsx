import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Lock } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  useEnterLabResults,
  useLabWorklist,
  useSendBackLabResult,
  useVerifyLabResults,
} from '@/api/generated/lab/lab';
import type {
  EnterLabResultsBodyEntriesItem,
  LabWorklistDepartment,
  LabWorklistRow,
} from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { CriticalBanner, FlagBadge, LabNav, PatientLine, PriorityBadge } from './components';
import {
  BENCHES,
  byPriority,
  entryOf,
  groupBySample,
  invalidateLab,
  labErrorText,
  referenceText,
  resultOf,
  type Draft,
} from './utils';

/**
 * /lab/bench?department=HAEM&tab=verify (spec W4): the bench of one department. "To enter" is a keyboard-fast grid:
 * the tests of each tube one under the other, Enter moves to the next box, Enter on the last box (or Ctrl+Enter
 * anywhere) saves every filled row. "To verify" lists entered results for a second technologist to check.
 */
export function BenchPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const canEnter = usePermission('lab.result.enter');
  const canVerify = usePermission('lab.result.verify');
  const department = (params.get('department') as LabWorklistDepartment | null) ?? 'HAEM';
  const tab = params.get('tab') === 'verify' || !canEnter ? 'verify' : 'enter';
  const set = (key: string, value: string) =>
    setParams(
      (p) => {
        p.set(key, value);
        return p;
      },
      { replace: true },
    );
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.bench.title')} description={t('lab.bench.description')} />
      <LabNav />
      <CriticalBanner />
      <div className="flex flex-wrap items-end gap-3">
        <NativeSelect
          aria-label={t('lab.department.label')}
          className="w-56"
          value={department}
          onChange={(e) => set('department', e.target.value)}
          options={BENCHES.map((d) => [d, t(`lab.department.${d}`)])}
        />
        <div role="tablist" aria-label={t('lab.bench.tabs')} className="flex gap-1 border-b">
          {canEnter && (
            <TabButton active={tab === 'enter'} onClick={() => set('tab', 'enter')}>
              {t('lab.bench.toEnter')}
            </TabButton>
          )}
          {canVerify && (
            <TabButton active={tab === 'verify'} onClick={() => set('tab', 'verify')}>
              {t('lab.bench.toVerify')}
            </TabButton>
          )}
        </div>
      </div>
      {tab === 'enter' ? (
        <EntryGrid key={department} department={department} />
      ) : (
        <VerifyList key={department} department={department} />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
        active ? 'border-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

/** The "to enter" grid. Exported for the keyboard-flow test. */
export function EntryGrid({ department }: { department: LabWorklistDepartment }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const list = useLabWorklist(
    { department, status: 'TO_ENTER', limit: 500 },
    { query: { refetchInterval: 60_000 } },
  );
  const enter = useEnterLabResults();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const inputs = useRef(new Map<string, HTMLInputElement | HTMLSelectElement>());
  if (list.isPending) return <Skeleton className="h-64 w-full" />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const groups = groupBySample(byPriority(list.data));
  if (!groups.length) return <EmptyState icon={FlaskConical} title={t('lab.bench.nothingToEnter')} />;
  const rows = groups
    .flatMap((g) => g.rows)
    .filter((r) => !r.qcLocked && r.item.test.resultType !== 'FORMULA');
  const order = rows.map((r) => r.item.id);
  const patch = (itemId: string, next: Partial<Draft>) =>
    setDrafts((d) => ({
      ...d,
      [itemId]: { value: '', qualifier: '', comment: '', dilution: '', ...d[itemId], ...next },
    }));
  const entries = rows
    .map((r) => entryOf(r, drafts[r.item.id]))
    .filter((e): e is EnterLabResultsBodyEntriesItem => e !== null);
  const save = () => {
    if (!entries.length || enter.isPending) return;
    enter.mutate(
      { data: { entries } },
      {
        onSuccess: (r) => {
          toast.success(t('lab.bench.saved', { count: r.results.length }));
          setDrafts({});
          void invalidateLab(queryClient);
          // critical values: the red banner at the top lists them with "log call" (BR-08)
          if (r.critical.length) {
            toast.warning(t('lab.bench.criticalSaved', { count: r.critical.length }));
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        },
        onError: (e) => toast.error(labErrorText(t, e)),
      },
    );
  };
  const next = (itemId: string) => {
    const i = order.indexOf(itemId);
    const nextId = order[i + 1];
    if (nextId) inputs.current.get(nextId)?.focus();
    else save();
  };
  const onKey = (itemId: string) => (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) save();
    else next(itemId);
  };
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.sampleNo ?? g.orderNo} className="rounded-lg border">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
            <PatientLine patient={g.patient} />
            <span className="flex items-center gap-2 text-sm">
              <PriorityBadge priority={g.priority} />
              <span className="font-mono">{g.sampleNo}</span>
              <span className="text-muted-foreground">{g.orderNo}</span>
            </span>
          </header>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-1 font-medium">{t('lab.bench.test')}</th>
                <th className="px-3 py-1 font-medium">{t('lab.bench.value')}</th>
                <th className="px-3 py-1 font-medium">{t('lab.bench.unit')}</th>
                <th className="px-3 py-1 font-medium">{t('lab.bench.previous')}</th>
                <th className="px-3 py-1 font-medium">{t('lab.bench.comment')}</th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <EntryRow
                  key={r.item.id}
                  row={r}
                  draft={drafts[r.item.id]}
                  onChange={(d) => patch(r.item.id, d)}
                  onKeyDown={onKey(r.item.id)}
                  register={(el) => {
                    if (el) inputs.current.set(r.item.id, el);
                    else inputs.current.delete(r.item.id);
                  }}
                />
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t bg-background py-3">
        <p className="text-sm text-muted-foreground">{t('lab.bench.keys')}</p>
        <Button className="min-h-11" disabled={!entries.length || enter.isPending} onClick={save}>
          {enter.isPending ? t('common.saving') : t('lab.bench.save', { count: entries.length })}
        </Button>
      </div>
    </div>
  );
}

function EntryRow({
  row,
  draft,
  onChange,
  onKeyDown,
  register,
}: {
  row: LabWorklistRow;
  draft: Draft | undefined;
  onChange: (d: Partial<Draft>) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  register: (el: HTMLInputElement | HTMLSelectElement | null) => void;
}) {
  const { t } = useTranslation();
  const { test } = row.item;
  const locked = row.qcLocked;
  const formula = test.resultType === 'FORMULA';
  const label = `${test.name} (${test.code})`;
  const value = draft?.value ?? '';
  return (
    <tr className={cn('border-t align-middle', locked && 'bg-muted/60')}>
      <td className="px-3 py-1">
        <span className="font-medium">{test.name}</span>
        <span className="block text-xs text-muted-foreground">{test.code}</span>
      </td>
      <td className="px-3 py-1">
        {locked ? (
          <StatusBadge tone="danger">
            <Lock className="size-3" aria-hidden /> {t('lab.bench.qcLocked')}
          </StatusBadge>
        ) : formula ? (
          <span className="text-muted-foreground">{t('lab.bench.formula')}</span>
        ) : test.resultType === 'OPTION' ? (
          <NativeSelect
            ref={register}
            aria-label={label}
            className="w-44"
            value={value}
            onChange={(e) => onChange({ value: e.target.value })}
            onKeyDown={onKeyDown}
            emptyLabel="—"
            options={test.options.map((o) => [o, o])}
          />
        ) : (
          <span className="flex items-center gap-1">
            {test.resultType === 'NUMERIC' && (
              <select
                aria-label={t('lab.bench.qualifier', { test: test.name })}
                className="h-11 rounded-md border bg-background px-1"
                value={draft?.qualifier ?? ''}
                onChange={(e) => onChange({ qualifier: e.target.value as Draft['qualifier'] })}
                tabIndex={-1}
              >
                <option value="">=</option>
                <option value="<">&lt;</option>
                <option value=">">&gt;</option>
              </select>
            )}
            <Input
              ref={register}
              aria-label={label}
              className={cn('h-11', test.resultType === 'NUMERIC' ? 'w-28 text-right font-mono' : 'w-56')}
              inputMode={test.resultType === 'NUMERIC' ? 'decimal' : undefined}
              autoComplete="off"
              value={value}
              onChange={(e) => onChange({ value: e.target.value })}
              onKeyDown={onKeyDown}
            />
            {test.resultType === 'NUMERIC' && (
              <Input
                aria-label={t('lab.bench.dilution', { test: test.name })}
                placeholder="×"
                className="h-11 w-14"
                inputMode="numeric"
                tabIndex={-1}
                value={draft?.dilution ?? ''}
                onChange={(e) => onChange({ dilution: e.target.value })}
              />
            )}
          </span>
        )}
      </td>
      <td className="px-3 py-1 text-muted-foreground">{test.unit}</td>
      <td className="px-3 py-1">
        {row.previous ? (
          <span className="inline-flex items-center gap-1">
            {row.previous.display} <FlagBadge flag={row.previous.flag} />
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className="px-3 py-1">
        {!locked && !formula && (
          <Input
            aria-label={t('lab.bench.commentFor', { test: test.name })}
            className="h-11"
            tabIndex={-1}
            value={draft?.comment ?? ''}
            onChange={(e) => onChange({ comment: e.target.value })}
          />
        )}
      </td>
    </tr>
  );
}

/** "To verify": results entered by someone else, ticked and verified together; one can be sent back with a reason. */
function VerifyList({ department }: { department: LabWorklistDepartment }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const list = useLabWorklist(
    { department, status: 'TO_VERIFY', limit: 500 },
    { query: { refetchInterval: 60_000 } },
  );
  const verify = useVerifyLabResults();
  const sendBack = useSendBackLabResult();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [back, setBack] = useState<{ id: string; test: string } | null>(null);
  if (list.isPending) return <Skeleton className="h-64 w-full" />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const rows = byPriority(list.data).filter((r) => resultOf(r.item));
  if (!rows.length) return <EmptyState icon={FlaskConical} title={t('lab.bench.nothingToVerify')} />;
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const ids = rows.map((r) => resultOf(r.item)!.id);
  const all = ids.every((id) => picked.has(id));
  return (
    <div className="space-y-3">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className="w-10 px-2 py-1">
              <Checkbox
                aria-label={t('lab.bench.pickAll')}
                className="size-5"
                checked={all}
                onCheckedChange={(v) => setPicked(v === true ? new Set(ids) : new Set())}
              />
            </th>
            <th className="px-2 py-1 font-medium">{t('lab.patient')}</th>
            <th className="px-2 py-1 font-medium">{t('lab.bench.test')}</th>
            <th className="px-2 py-1 font-medium">{t('lab.bench.value')}</th>
            <th className="px-2 py-1 font-medium">{t('lab.bench.reference')}</th>
            <th className="px-2 py-1 font-medium">{t('lab.bench.previous')}</th>
            <th className="px-2 py-1" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const res = resultOf(r.item)!;
            return (
              <tr key={res.id} className={cn('border-t', res.critical && 'bg-red-50')}>
                <td className="px-2 py-1">
                  <Checkbox
                    aria-label={t('lab.bench.pick', { test: r.item.test.name, patient: r.patient.fullName })}
                    className="size-5"
                    checked={picked.has(res.id)}
                    onCheckedChange={() => toggle(res.id)}
                  />
                </td>
                <td className="px-2 py-1">
                  {r.patient.fullName}
                  <span className="block font-mono text-xs text-muted-foreground">
                    {r.patient.uhid} · {r.sampleNo}
                  </span>
                </td>
                <td className="px-2 py-1">{r.item.test.name}</td>
                <td className="px-2 py-1 font-mono">
                  {res.display} {res.unit} <FlagBadge flag={res.flag} />
                  {res.deltaFail && <StatusBadge tone="warning">{t('lab.bench.deltaFail')}</StatusBadge>}
                  {res.comment && (
                    <span className="block font-sans text-xs text-muted-foreground">{res.comment}</span>
                  )}
                </td>
                <td className="px-2 py-1 text-muted-foreground">
                  {referenceText(res.refLow, res.refHigh, res.refText)}
                </td>
                <td className="px-2 py-1">{r.previous?.display ?? '—'}</td>
                <td className="px-2 py-1 text-right">
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setBack({ id: res.id, test: r.item.test.name })}
                  >
                    {t('lab.bench.sendBack')}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex justify-end">
        <Button
          className="min-h-11"
          disabled={!picked.size || verify.isPending}
          onClick={() =>
            verify.mutate(
              { data: { resultIds: [...picked] } },
              {
                onSuccess: (r) => {
                  toast.success(t('lab.bench.verified', { count: r.length }));
                  setPicked(new Set());
                  void invalidateLab(queryClient);
                },
                onError: (e) => toast.error(labErrorText(t, e)),
              },
            )
          }
        >
          {t('lab.bench.verify', { count: picked.size })}
        </Button>
      </div>
      <ReasonDialog
        open={!!back}
        onOpenChange={(v) => !v && setBack(null)}
        title={t('lab.bench.sendBackTitle', { test: back?.test ?? '' })}
        confirmLabel={t('lab.bench.sendBack')}
        minLength={3}
        pending={sendBack.isPending}
        onConfirm={(reason) =>
          back &&
          sendBack.mutate(
            { id: back.id, data: { reason } },
            {
              onSuccess: () => {
                toast.success(t('lab.bench.sentBack'));
                setBack(null);
                void invalidateLab(queryClient);
              },
              onError: (e) => toast.error(labErrorText(t, e)),
            },
          )
        }
      />
    </div>
  );
}
