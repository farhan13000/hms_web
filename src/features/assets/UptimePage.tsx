import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useGetAssetUptime } from '@/api/generated/assets/assets';
import type { GetAssetUptimeCriticality } from '@/api/generated/model';
import { PageHeader } from '@/components/hms/PageHeader';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ListShell, NativeSelect } from '@/features/materials/shared';
import { AssetBadge, AssetsTabs } from './shared';
import { CRITICALITY, isoDay, minutesText } from './utils';

/** /assets/uptime: uptime %, breakdowns and mean time to repair per device, with PPM compliance for the period. */
export function UptimePage() {
  const { t } = useTranslation();
  const [range, setRange] = useState(() => {
    const now = new Date();
    return { from: isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDay(now) };
  });
  const [criticality, setCriticality] = useState<'' | GetAssetUptimeCriticality>('');
  const valid = !!range.from && !!range.to && range.from <= range.to;
  const q = useGetAssetUptime({ ...range, criticality: criticality || undefined }, { query: { enabled: valid } });
  const s = q.data?.summary;
  return (
    <div>
      <PageHeader title={t('assets.uptime.title')} description={t('assets.uptime.text')} />
      <AssetsTabs />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="up-from" className="text-sm font-medium">
            {t('assets.uptime.from')}
          </label>
          <Input id="up-from" type="date" className="h-11" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
        </div>
        <div>
          <label htmlFor="up-to" className="text-sm font-medium">
            {t('assets.uptime.to')}
          </label>
          <Input id="up-to" type="date" className="h-11" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
        </div>
        <NativeSelect className="w-44" label={t('assets.f.criticality')} value={criticality} onChange={(v) => setCriticality(v as GetAssetUptimeCriticality | '')}>
          <option value="">{t('materials.common.allStatuses')}</option>
          {CRITICALITY.map((c) => (
            <option key={c} value={c}>
              {t(`assets.criticality.${c}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      {!valid && (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {t('assets.uptime.badRange')}
        </p>
      )}
      {s && (
        <dl className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
          {[
            ['assets', String(s.assets)],
            ['uptime', `${s.uptimePct.toFixed(1)}%`],
            ['breakdowns', String(s.breakdowns)],
            ['mttr', minutesText(s.mttrMinutes)],
            ['ppm', s.ppmCompliancePct === null ? '—' : `${s.ppmCompliancePct.toFixed(0)}%`],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">{t(`assets.uptime.sum.${k}`)}</dt>
              <dd className="text-xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <ListShell isLoading={valid && q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.rows.length} empty={t('assets.uptime.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('assets.tickets.asset')}</TableHead>
              <TableHead>{t('assets.f.criticality')}</TableHead>
              <TableHead className="text-right">{t('assets.uptime.sum.uptime')}</TableHead>
              <TableHead className="text-right">{t('assets.uptime.downtime')}</TableHead>
              <TableHead className="text-right">{t('assets.uptime.sum.breakdowns')}</TableHead>
              <TableHead className="text-right">{t('assets.uptime.sum.mttr')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.rows.map((r) => (
              <TableRow key={r.asset.id}>
                <TableCell>
                  <Link className="underline underline-offset-2" to={`/assets/${r.asset.id}`}>
                    {r.asset.name}
                  </Link>{' '}
                  <span className="font-mono text-xs text-muted-foreground">{r.asset.tag}</span>
                </TableCell>
                <TableCell>
                  <AssetBadge value={r.asset.criticality} group="criticality" />
                </TableCell>
                <TableCell className={r.uptimePct < 95 ? 'text-right font-semibold text-red-700' : 'text-right'}>{r.uptimePct.toFixed(1)}%</TableCell>
                <TableCell className="text-right">{minutesText(r.downMinutes)}</TableCell>
                <TableCell className="text-right">{r.breakdowns}</TableCell>
                <TableCell className="text-right">{minutesText(r.mttrMinutes)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ListShell>
    </div>
  );
}
