import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import {
  useLabQcChart,
  useLabQcCorrectiveAction,
  useListLabQcLocks,
  useListLabQcMaterials,
  useRecordLabQcRun,
} from '@/api/generated/lab/lab';
import type { LabQcLock, LabQcMaterial, LabQcRun } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';
import { LabNav } from './components';
import { invalidateLab, labErrorText, ljLines, ljPoints, materialLabel, parseValue } from './utils';

const LINE = '#B4442E'; // clinical domain colour
const DOT = { PASS: LINE, WARN: '#b45309', REJECT: '#b91c1c' };

/**
 * /lab/qc (spec W7): enter today's control value for an analyzer + test + level; the API applies the Westgard
 * rules and, on a reject, locks that test on that analyzer (no patient results until a corrective action is
 * recorded). The Levey-Jennings chart shows the runs against the target mean and ±1, 2, 3 SD.
 */
export function QcPage() {
  const { t } = useTranslation();
  const materials = useListLabQcMaterials();
  const [materialId, setMaterialId] = useState('');
  const active = (materials.data ?? []).filter((m) => m.isActive);
  const material = active.find((m) => m.id === materialId) ?? active[0] ?? null;
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.qc.title')} description={t('lab.qc.description')} />
      <LabNav />
      <Locks />
      {materials.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : materials.isError ? (
        <ErrorState error={materials.error} onRetry={() => void materials.refetch()} />
      ) : !material ? (
        <EmptyState
          icon={ShieldCheck}
          title={t('lab.qc.noMaterials')}
          description={t('lab.qc.noMaterialsHint')}
        />
      ) : (
        <>
          <NativeSelect
            aria-label={t('lab.qc.material')}
            className="max-w-xl"
            value={material.id}
            onChange={(e) => setMaterialId(e.target.value)}
            options={active.map((m) => [m.id, materialLabel(m)])}
          />
          <RunEntry material={material} />
          <LeveyJennings material={material} />
        </>
      )}
    </div>
  );
}

function RunEntry({ material }: { material: LabQcMaterial }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const canEnter = usePermission('lab.qc.enter');
  const record = useRecordLabQcRun();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  if (!canEnter) return null;
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-lg border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const v = parseValue(value);
        if (v === null) return setError(t('lab.errors.form.number'));
        setError(undefined);
        record.mutate(
          { data: { materialId: material.id, value: v } },
          {
            onSuccess: (r) => {
              setValue('');
              void invalidateLab(queryClient);
              const outcome = t(`lab.qc.outcome.${r.run.outcome}`);
              if (r.locked) toast.error(t('lab.qc.lockedNow', { outcome }));
              else if (r.run.outcome === 'WARN_1_2S') toast.warning(outcome);
              else toast.success(r.unlocked ? t('lab.qc.unlockedNow') : outcome);
            },
            onError: (e2) => setError(labErrorText(t, e2)),
          },
        );
      }}
    >
      <FormField
        id={`${id}-v`}
        label={t('lab.qc.value', { unit: material.test.unit ?? '' })}
        hint={t('lab.qc.target', { mean: material.mean, sd: material.sd })}
      >
        <Input
          id={`${id}-v`}
          className="h-11 w-40 font-mono"
          inputMode="decimal"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </FormField>
      <Button type="submit" className="min-h-11" disabled={record.isPending}>
        {t('lab.qc.record')}
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

const outcomeTone = (r: Pick<LabQcRun, 'outcome'>) =>
  r.outcome === 'PASS' ? 'success' : r.outcome === 'WARN_1_2S' ? 'warning' : 'danger';

/** The chart: one point per run at its distance from the target in SD; the lines are the mean and ±1/2/3 SD. */
function LeveyJennings({ material }: { material: LabQcMaterial }) {
  const { t } = useTranslation();
  const chart = useLabQcChart({ materialId: material.id });
  if (chart.isPending) return <Skeleton className="h-72 w-full" />;
  if (chart.isError) return <ErrorState error={chart.error} onRetry={() => void chart.refetch()} />;
  const points = ljPoints(chart.data.runs);
  const lines = ljLines(material.mean, material.sd);
  if (!points.length) return <EmptyState icon={ShieldCheck} title={t('lab.qc.noRuns')} />;
  return (
    <figure className="space-y-2 rounded-lg border p-3">
      <figcaption className="text-sm font-semibold">
        {t('lab.qc.chart', { name: materialLabel(material) })}
      </figcaption>
      <div className="h-72" data-testid="lj-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 56, bottom: 0, left: -16 }}>
            <CartesianGrid stroke="#e5e7eb" vertical={false} horizontal={false} />
            <XAxis
              dataKey="n"
              tick={{ fontSize: 11, fill: '#6b7280' }}
              stroke="#d1d5db"
              tickFormatter={(n: number) => formatDate(points[n - 1]?.at ?? '')}
              minTickGap={24}
            />
            <YAxis
              domain={[-4, 4]}
              ticks={[-3, -2, -1, 0, 1, 2, 3]}
              tick={{ fontSize: 11, fill: '#6b7280' }}
              stroke="#d1d5db"
              tickFormatter={(k: number) => (k === 0 ? 'x̄' : `${k > 0 ? '+' : ''}${k}SD`)}
            />
            {lines.map((l) => (
              <ReferenceLine
                key={l.k}
                y={l.k}
                stroke={Math.abs(l.k) === 3 ? '#b91c1c' : Math.abs(l.k) === 2 ? '#d97706' : '#9ca3af'}
                strokeDasharray={l.k === 0 ? undefined : '4 4'}
                label={{ value: String(l.value), position: 'right', fontSize: 11, fill: '#4b5563' }}
              />
            ))}
            <Tooltip
              labelFormatter={(_, payload) => {
                const p = payload?.[0]?.payload as (typeof points)[number] | undefined;
                return p ? formatDateTime(p.at) : '';
              }}
              formatter={(_v, _n, item) => {
                const p = item.payload as (typeof points)[number];
                return [
                  `${p.value} (${p.z > 0 ? '+' : ''}${p.z} SD) · ${t(`lab.qc.outcome.${p.outcome}`)}`,
                  '',
                ];
              }}
            />
            <Line
              type="linear"
              dataKey="z"
              stroke={LINE}
              strokeWidth={2}
              isAnimationActive={false}
              dot={(props: {
                cx?: number;
                cy?: number;
                payload?: (typeof points)[number];
                index?: number;
              }) => {
                const { cx = 0, cy = 0, payload, index } = props;
                const fill = payload?.reject ? DOT.REJECT : payload?.warn ? DOT.WARN : DOT.PASS;
                return (
                  <circle
                    key={index}
                    cx={cx}
                    cy={cy}
                    r={payload?.reject ? 6 : 4.5}
                    fill={fill}
                    stroke="#fff"
                    strokeWidth={2}
                  />
                );
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary className="min-h-11 cursor-pointer py-2 text-sm text-muted-foreground">
          {t('lab.qc.table')}
        </summary>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">{t('lab.qc.at')}</th>
              <th className="py-1 font-medium">{t('lab.qc.valueShort')}</th>
              <th className="py-1 font-medium">SD</th>
              <th className="py-1 font-medium">{t('lab.qc.result')}</th>
              <th className="py-1 font-medium">{t('lab.qc.by')}</th>
            </tr>
          </thead>
          <tbody>
            {[...chart.data.runs].reverse().map((r) => (
              <tr key={r.id} className="border-t">
                <td className="py-1">{formatDateTime(r.runAt)}</td>
                <td className="py-1 font-mono">{r.value}</td>
                <td className="py-1 font-mono">{r.z}</td>
                <td className="py-1">
                  <StatusBadge tone={outcomeTone(r)}>{t(`lab.qc.outcome.${r.outcome}`)}</StatusBadge>
                </td>
                <td className="py-1">{r.by?.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Tests locked by a failed control, each waiting for a corrective action (which unlocks it). */
function Locks() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canManage = usePermission('lab.qc.manage');
  const locks = useListLabQcLocks({ open: 'true' }, { query: { refetchInterval: 60_000 } });
  const act = useLabQcCorrectiveAction();
  const [fixing, setFixing] = useState<LabQcLock | null>(null);
  if (!locks.data?.length) return null;
  return (
    <section
      aria-label={t('lab.qc.locks')}
      className="space-y-2 rounded-lg border-2 border-red-500 bg-red-50 p-3"
    >
      <h2 className="font-semibold text-red-900">{t('lab.qc.locksCount', { count: locks.data.length })}</h2>
      <ul className="space-y-2">
        {locks.data.map((l) => (
          <li
            key={l.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white p-2 text-sm"
          >
            <span>
              <span className="font-medium">
                {l.analyzer.name} · {l.test.name}
              </span>{' '}
              · {t(`lab.qc.outcome.${l.outcome}`)} · {formatDateTime(l.lockedAt)}
            </span>
            {canManage && (
              <Button className="min-h-11" variant="outline" onClick={() => setFixing(l)}>
                {t('lab.qc.correct')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ReasonDialog
        open={!!fixing}
        onOpenChange={(v) => !v && setFixing(null)}
        title={t('lab.qc.correctTitle', {
          test: fixing?.test.name ?? '',
          analyzer: fixing?.analyzer.name ?? '',
        })}
        description={t('lab.qc.correctHint')}
        confirmLabel={t('lab.qc.correct')}
        minLength={5}
        pending={act.isPending}
        onConfirm={(action) =>
          fixing &&
          act.mutate(
            { id: fixing.id, data: { action } },
            {
              onSuccess: () => {
                toast.success(t('lab.qc.corrected'));
                setFixing(null);
                void invalidateLab(queryClient);
              },
              onError: (e) => toast.error(labErrorText(t, e)),
            },
          )
        }
      />
    </section>
  );
}
