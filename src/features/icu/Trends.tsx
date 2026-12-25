import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { IcuFlowsheet, IcuStay } from '@/api/generated/model';
import { ErrorState } from '@/components/hms/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime, formatTime } from '@/lib/format';
import { useFlowsheet } from './useFlowsheet';
import { seriesOf, TREND_PARAMS, WINDOWS } from './utils';

const STROKE = '#0E7C7B';

/** Trend lines of the main vitals over the window, one small chart per measure (one y-scale each), or a table. */
export function Trends({ stay }: { stay: IcuStay }) {
  const { t } = useTranslation();
  const [hours, setHours] = useState<number>(72);
  const [table, setTable] = useState(false);
  const sheet = useFlowsheet(stay, hours);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {WINDOWS.map((h) => (
          <Button
            key={h}
            variant={h === hours ? 'default' : 'outline'}
            className="min-h-11"
            aria-pressed={h === hours}
            onClick={() => setHours(h)}
          >
            {t(`icu.flow.windows.${h}`)}
          </Button>
        ))}
        <Button variant="outline" className="ml-auto min-h-11" onClick={() => setTable((v) => !v)}>
          {table ? t('icu.trends.charts') : t('icu.trends.table')}
        </Button>
      </div>
      {sheet.isError ? (
        <ErrorState error={sheet.error} onRetry={() => void sheet.refetch()} />
      ) : !sheet.data ? (
        <Skeleton className="h-96 w-full" />
      ) : table ? (
        <TrendTable sheet={sheet.data} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {TREND_PARAMS.map((p) => (
            <TrendChart key={p} sheet={sheet.data} param={p} />
          ))}
        </div>
      )}
    </div>
  );
}

function TrendChart({ sheet, param }: { sheet: IcuFlowsheet; param: string }) {
  const { t } = useTranslation();
  const data = seriesOf(sheet, param);
  const def = sheet.params.find((p) => p.code === param);
  const last = data.at(-1);
  return (
    <figure className="rounded-lg border p-3" aria-label={t(`icu.param.${param}`)}>
      <figcaption className="mb-1 flex items-baseline justify-between text-sm">
        <span className="font-medium">
          {t(`icu.param.${param}`)} {def?.unit && <span className="text-muted-foreground">({def.unit})</span>}
        </span>
        <span className="text-lg font-semibold tabular-nums">{last ? last.value : '—'}</span>
      </figcaption>
      {data.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">{t('icu.trends.none')}</p>
      ) : (
        <div className="h-36">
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
              <Line
                type="monotone"
                dataKey="value"
                name={t(`icu.param.${param}`)}
                stroke={STROKE}
                strokeWidth={2}
                dot={{ r: 4 }}
                activeDot={{ r: 6 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

function TrendTable({ sheet }: { sheet: IcuFlowsheet }) {
  const { t } = useTranslation();
  const rows = sheet.entries
    .filter((e) => (TREND_PARAMS as readonly string[]).includes(e.param) && !e.artefact)
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm" aria-label={t('icu.trends.table')}>
        <thead className="bg-muted/60 text-left">
          <tr>
            <th className="px-3 py-2 font-medium">{t('icu.trends.time')}</th>
            <th className="px-3 py-2 font-medium">{t('icu.flow.param')}</th>
            <th className="px-3 py-2 text-right font-medium">{t('icu.trends.value')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className="border-t">
              <td className="px-3 py-1">{formatDateTime(e.at)}</td>
              <td className="px-3 py-1">{t(`icu.param.${e.param}`)}</td>
              <td className="px-3 py-1 text-right tabular-nums">{e.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
