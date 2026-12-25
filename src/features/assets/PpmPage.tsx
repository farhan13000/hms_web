import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { generatePpmTickets, useListPpmDue } from '@/api/generated/assets/assets';
import type { PpmDueRow } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { AssetsTabs } from './shared';
import { useAssetAction } from './useAssetAction';
import { isoDay, monthGrid, monthRange } from './utils';

/**
 * /assets/ppm: the month's PPM and calibration due dates as a calendar. Overdue ones are red; a tick means a ticket
 * is already open. "Make tickets" opens jobs for everything due up to the month end.
 */
export function PpmPage() {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const range = monthRange(month.y, month.m);
  const q = useListPpmDue(range);
  const { busy, run } = useAssetAction();
  const [today] = useState(() => isoDay(new Date()));
  const shift = (by: number) =>
    setMonth(({ y, m }) => {
      const d = new Date(y, m + by, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  const byDay = new Map<string, PpmDueRow[]>();
  for (const r of q.data ?? []) byDay.set(r.dueOn, [...(byDay.get(r.dueOn) ?? []), r]);
  const title = new Date(month.y, month.m, 1).toLocaleDateString(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' });
  const weekdays = Array.from({ length: 7 }, (_, k) => new Date(2024, 0, 1 + k).toLocaleDateString(i18n.language === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short' }));
  const open = (q.data ?? []).filter((r) => !r.openTicketId).length;
  return (
    <div>
      <PageHeader
        title={t('assets.ppm.title')}
        description={t('assets.ppm.text')}
        actions={
          <Can permission="assets.maintenance">
            <Button
              className="min-h-11"
              disabled={busy || open === 0}
              onClick={() =>
                void run(() => generatePpmTickets({ to: range.to })).then((r) => {
                  if (r) toast.success(t('assets.ppm.made', { count: r.created }));
                })
              }
            >
              {t('assets.ppm.generate', { count: open })}
            </Button>
          </Can>
        }
      />
      <AssetsTabs />
      <div className="mb-3 flex items-center gap-2">
        <Button variant="outline" size="icon" className="size-11" aria-label={t('assets.ppm.prev')} onClick={() => shift(-1)}>
          <ChevronLeft aria-hidden />
        </Button>
        <h2 className="min-w-40 text-center font-semibold" aria-live="polite">
          {title}
        </h2>
        <Button variant="outline" size="icon" className="size-11" aria-label={t('assets.ppm.next')} onClick={() => shift(1)}>
          <ChevronRight aria-hidden />
        </Button>
      </div>
      {q.isLoading && <Skeleton className="h-96 w-full" />}
      {q.error && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && (
        <>
          <table className="w-full table-fixed border-collapse text-sm">
            <caption className="sr-only">{t('assets.ppm.caption', { month: title })}</caption>
            <thead>
              <tr>
                {weekdays.map((w) => (
                  <th key={w} scope="col" className="border-b p-1 text-left font-medium text-muted-foreground">
                    {w}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {monthGrid(month.y, month.m).map((week, k) => (
                <tr key={k}>
                  {week.map((day, j) => (
                    <td key={j} className={cn('h-24 border align-top p-1', !day && 'bg-muted/40', day === today && 'ring-2 ring-primary ring-inset')}>
                      {day && (
                        <>
                          <div className="text-xs text-muted-foreground">{Number(day.slice(8))}</div>
                          <ul className="space-y-0.5">
                            {(byDay.get(day) ?? []).map((r) => (
                              <li key={r.planId}>
                                <Link
                                  to={`/assets/${r.asset.id}`}
                                  className={cn(
                                    'block truncate rounded px-1 text-xs underline-offset-2 hover:underline',
                                    r.overdue ? 'bg-red-100 text-red-900' : 'bg-sky-50 text-sky-900',
                                  )}
                                  title={`${r.asset.name} · ${t(`assets.type.${r.kind}`)}`}
                                >
                                  {r.openTicketId ? '✓ ' : ''}
                                  {r.asset.tag} · {t(`assets.ppm.short.${r.kind}`)}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {q.data.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{t('assets.ppm.empty')}</p>}
          <p className="mt-2 text-xs text-muted-foreground">{t('assets.ppm.legend')}</p>
        </>
      )}
    </div>
  );
}
