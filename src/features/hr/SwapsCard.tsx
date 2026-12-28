import { useTranslation } from 'react-i18next';
import { decideHrSwap, useListHrSwaps } from '@/api/generated/hr/hr';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { useHrAction } from './useHrAction';

/** Shift swaps waiting for the in-charge (spec F6): approve exchanges the two shifts, the rules are checked again. */
export function SwapsCard() {
  const { t } = useTranslation();
  const { data } = useListHrSwaps({ status: 'PENDING', pageSize: 50 });
  const { busy, run } = useHrAction();
  if (!data?.items.length) return null;
  return (
    <section aria-labelledby="swaps-title" className="mt-6 rounded-md border p-3">
      <h2 id="swaps-title" className="mb-2 font-semibold">
        {t('hr.swaps.title', { count: data.total })}
      </h2>
      <ul className="divide-y">
        {data.items.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className="flex-1">
              {s.a.employee.name} ({formatDate(s.a.date)} {s.a.shiftCode}) ⇄ {s.b.employee.name} ({formatDate(s.b.date)}{' '}
              {s.b.shiftCode}) · {s.reason}
            </span>
            <Button size="sm" className="min-h-11" disabled={busy} onClick={() => void run(() => decideHrSwap(s.id, { approve: true }), t('hr.swaps.approved'))}>
              {t('hr.common.approve')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => void run(() => decideHrSwap(s.id, { approve: false }), t('hr.swaps.rejected'))}
            >
              {t('hr.common.reject')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
