import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import type { NursingVitals } from '@/api/generated/model';
import { useNursingVitalsChart, useRecordNursingVitals } from '@/api/generated/nursing/nursing';
import { usePermissions } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { errorText } from '@/lib/form-errors';
import { formatDateTime, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  emptyVitals as empty,
  VITAL_FIELDS as FIELDS,
  vitalsBody,
  vitalsSchema as schema,
  type VitalsValues as Values,
} from './forms';
import { NEWS2_TONE, invalidateNursing, problemCode, wardErrorText } from './utils';
import { problemOf } from '@/api/problem';

/**
 * Vitals (M04 W6): one line of boxes, Enter saves, NEWS2 is worked out by the API and shown at once. A value
 * outside the usual range asks "are you sure?" and is sent again with the confirmation. Trends below: one small
 * chart per measure (each its own scale), the table of readings under them.
 */
export function VitalsTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const id = useId();
  const queryClient = useQueryClient();
  const chart = useNursingVitalsChart(admissionId);
  const record = useRecordNursingVitals();
  const [unusual, setUnusual] = useState<{ values: Values; messages: string[] } | null>(null);
  const [result, setResult] = useState<NursingVitals | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: empty });
  const errors = form.formState.errors;
  const canRecord = live && has('nursing.vitals.record');

  const send = (values: Values, confirm: boolean) =>
    record.mutate(
      { admissionId, data: vitalsBody(values, confirm) },
      {
        onSuccess: (row) => {
          setUnusual(null);
          setResult(row);
          form.reset(empty);
          toast.success(t('ward.vitals.saved'));
          void invalidateNursing(queryClient);
        },
        onError: (err) => {
          if (problemCode(err) === 'VITALS_OUT_OF_RANGE') {
            setUnusual({ values, messages: (problemOf(err)?.errors ?? []).map((e) => e.message) });
          } else toast.error(wardErrorText(t, err));
        },
      },
    );
  const submit = form.handleSubmit((v) => send(v, false));

  const items = chart.data?.items ?? [];
  const firstError = FIELDS.map((f) => errors[f]?.message).find(Boolean);

  return (
    <div className="space-y-4">
      {chart.data && (
        <p className={cn('text-sm', chart.data.overdue && 'font-semibold text-red-700')}>
          {chart.data.overdue
            ? t('ward.vitals.overdue', { time: formatDateTime(chart.data.nextDueAt) })
            : t('ward.vitals.nextDue', {
                time: formatDateTime(chart.data.nextDueAt),
                hours: chart.data.everyHours,
              })}
        </p>
      )}
      {canRecord && (
        <form
          aria-label={t('ward.vitals.entry')}
          className="space-y-2 rounded-lg border bg-background p-3"
          onSubmit={(e) => void submit(e)}
        >
          <div className="flex flex-wrap items-end gap-2">
            {FIELDS.map((f, i) => (
              <label key={f} className="flex w-24 flex-col gap-1 text-xs font-medium" htmlFor={`${id}-${f}`}>
                {t(`ward.vitals.f.${f}`)}
                <Input
                  id={`${id}-${f}`}
                  inputMode="decimal"
                  autoFocus={i === 0}
                  aria-invalid={!!errors[f]}
                  className="h-11 text-base"
                  {...form.register(f)}
                />
              </label>
            ))}
            <label className="flex w-28 flex-col gap-1 text-xs font-medium" htmlFor={`${id}-o2`}>
              {t('ward.vitals.f.onOxygen')}
              <NativeSelect
                id={`${id}-o2`}
                emptyLabel="—"
                options={[
                  ['no', t('ward.vitals.air')],
                  ['yes', t('ward.vitals.oxygen')],
                ]}
                {...form.register('onOxygen')}
              />
            </label>
            <label className="flex w-36 flex-col gap-1 text-xs font-medium" htmlFor={`${id}-acvpu`}>
              {t('ward.vitals.f.consciousness')}
              <NativeSelect
                id={`${id}-acvpu`}
                emptyLabel="—"
                options={(['A', 'C', 'V', 'P', 'U'] as const).map((c) => [c, t(`ward.vitals.acvpu.${c}`)])}
                {...form.register('consciousness')}
              />
            </label>
            <Button type="submit" className="min-h-11" disabled={record.isPending}>
              {record.isPending ? t('common.saving') : t('ward.vitals.save')}
            </Button>
          </div>
          {firstError && (
            <p role="alert" className="text-sm text-destructive">
              {errorText(firstError)}
            </p>
          )}
          {result && (
            <p role="status" className="flex flex-wrap items-center gap-2 text-sm">
              {t('ward.vitals.recorded', { time: formatTime(result.at) })}
              {result.news2 !== null && result.news2Risk ? (
                <StatusBadge tone={NEWS2_TONE[result.news2Risk] ?? 'neutral'}>
                  {t('ward.news2', { score: result.news2 })} · {t(`ward.news2Risk.${result.news2Risk}`)}
                </StatusBadge>
              ) : (
                <span className="text-muted-foreground">{t('ward.vitals.news2Partial')}</span>
              )}
              {result.news2Risk === 'HIGH' && (
                <span className="font-semibold text-red-700">{t('ward.vitals.callDoctor')}</span>
              )}
            </p>
          )}
        </form>
      )}
      {chart.isPending ? (
        <Skeleton className="h-64" />
      ) : chart.isError ? (
        <ErrorState error={chart.error} onRetry={() => void chart.refetch()} />
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">{t('ward.vitals.empty')}</p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Trend
              title={t('ward.vitals.chart.news2')}
              items={items}
              lines={[['news2', t('ward.vitals.chart.news2')]]}
            />
            <Trend
              title={t('ward.vitals.chart.temperature')}
              items={items}
              lines={[['temperatureF', t('ward.vitals.f.temperatureF')]]}
            />
            <Trend
              title={t('ward.vitals.chart.pulse')}
              items={items}
              lines={[['pulse', t('ward.vitals.f.pulse')]]}
            />
            <Trend
              title={t('ward.vitals.chart.bp')}
              items={items}
              lines={[
                ['bpSystolic', t('ward.vitals.f.bpSystolic')],
                ['bpDiastolic', t('ward.vitals.f.bpDiastolic')],
              ]}
            />
            <Trend
              title={t('ward.vitals.chart.spo2')}
              items={items}
              lines={[['spo2', t('ward.vitals.f.spo2')]]}
            />
          </div>
          <VitalsTable items={items} />
        </>
      )}
      <ConfirmDialog
        open={!!unusual}
        onOpenChange={(open) => !open && setUnusual(null)}
        title={t('ward.vitals.unusualTitle')}
        description={
          <span className="block space-y-1">
            {t('ward.vitals.unusualText')}
            {unusual?.messages.map((m) => (
              <span key={m} className="block font-medium text-red-800">
                {m}
              </span>
            ))}
          </span>
        }
        confirmLabel={t('ward.vitals.unusualConfirm')}
        pending={record.isPending}
        onConfirm={() => unusual && send(unusual.values, true)}
      />
    </div>
  );
}

// Palette slots 1 and 2 (validated defaults of the chart guide): blue, then orange.
const SERIES = ['#257de0', '#f47230'] as const;
type Measure = 'news2' | 'temperatureF' | 'pulse' | 'bpSystolic' | 'bpDiastolic' | 'spo2';

function Trend({
  title,
  items,
  lines,
}: {
  title: string;
  items: NursingVitals[];
  lines: [Measure, string][];
}) {
  const data = items
    .filter((v) => lines.some(([k]) => v[k] !== null))
    .map((v) => ({ at: v.at, ...Object.fromEntries(lines.map(([k]) => [k, v[k]])) }));
  return (
    <figure className="rounded-lg border bg-background p-3">
      <figcaption className="pb-2 text-sm font-medium">{title}</figcaption>
      {data.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">—</p>
      ) : (
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 12, bottom: 0, left: -16 }}>
              <CartesianGrid stroke="#e5e7eb" vertical={false} />
              <XAxis
                dataKey="at"
                tickFormatter={(v: string) => formatTime(v)}
                tick={{ fontSize: 11, fill: '#6b7280' }}
                stroke="#d1d5db"
                minTickGap={24}
              />
              <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} stroke="#d1d5db" domain={['auto', 'auto']} />
              <Tooltip labelFormatter={(v) => formatDateTime(String(v))} />
              {lines.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
              {lines.map(([key, name], i) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={name}
                  stroke={SERIES[i]}
                  strokeWidth={2}
                  dot={{ r: 4 }}
                  activeDot={{ r: 6 }}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

function VitalsTable({ items }: { items: NursingVitals[] }) {
  const { t } = useTranslation();
  const show = (v: number | null) => (v === null ? '—' : v);
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('ward.vitals.table')}</caption>
        <thead className="bg-muted/50 text-left">
          <tr>
            <th className="p-2">{t('ward.vitals.at')}</th>
            <th className="p-2">{t('ward.vitals.f.temperatureF')}</th>
            <th className="p-2">{t('ward.vitals.f.pulse')}</th>
            <th className="p-2">{t('ward.vitals.bp')}</th>
            <th className="p-2">{t('ward.vitals.f.respRate')}</th>
            <th className="p-2">{t('ward.vitals.f.spo2')}</th>
            <th className="p-2">{t('ward.vitals.f.onOxygen')}</th>
            <th className="p-2">{t('ward.vitals.f.consciousness')}</th>
            <th className="p-2">{t('ward.vitals.chart.news2')}</th>
            <th className="p-2">{t('ward.vitals.by')}</th>
          </tr>
        </thead>
        <tbody>
          {[...items].reverse().map((v) => (
            <tr key={v.id} className="border-t">
              <td className="p-2 whitespace-nowrap">{formatDateTime(v.at)}</td>
              <td className="p-2">{show(v.temperatureF)}</td>
              <td className="p-2">{show(v.pulse)}</td>
              <td className="p-2">
                {v.bpSystolic !== null && v.bpDiastolic !== null ? `${v.bpSystolic}/${v.bpDiastolic}` : '—'}
              </td>
              <td className="p-2">{show(v.respRate)}</td>
              <td className="p-2">{show(v.spo2)}</td>
              <td className="p-2">
                {v.onOxygen === null ? '—' : v.onOxygen ? t('ward.vitals.oxygen') : t('ward.vitals.air')}
              </td>
              <td className="p-2">{v.consciousness ?? '—'}</td>
              <td className="p-2">
                {v.news2 !== null && v.news2Risk ? (
                  <StatusBadge tone={NEWS2_TONE[v.news2Risk] ?? 'neutral'}>{v.news2}</StatusBadge>
                ) : (
                  '—'
                )}
                {v.outOfRange && (
                  <span className="ml-1 text-xs text-red-700">{t('ward.vitals.flagged')}</span>
                )}
              </td>
              <td className="p-2">{v.recordedBy.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
