import { useTranslation } from 'react-i18next';
import type { OpdSlotGrid } from '@/api/generated/model';
import { cn } from '@/lib/utils';
import { addDays, dayParts, time12, todayIST } from './utils';

/** Today and the next days up to the booking window (spec W2 note 4). */
export function DateStrip({
  value,
  days,
  onChange,
}: {
  value: string;
  days: number;
  onChange: (date: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const today = todayIST();
  const dates = Array.from({ length: days + 1 }, (_, i) => addDays(today, i));
  return (
    <div role="radiogroup" aria-label={t('opd.date')} className="flex gap-2 overflow-x-auto pb-1">
      {dates.map((d) => {
        const { weekday, day } = dayParts(d, i18n.language);
        const selected = d === value;
        return (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={d === today ? t('opd.today') : `${weekday} ${day}`}
            onClick={() => onChange(d)}
            className={cn(
              'flex min-h-14 min-w-14 flex-col items-center justify-center rounded-md border px-2 text-sm',
              'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
              selected ? 'border-access bg-access text-white' : 'hover:bg-muted',
            )}
          >
            <span className="text-xs">{d === today ? t('opd.today') : weekday}</span>
            <span className="text-lg font-semibold">{day}</span>
          </button>
        );
      })}
    </div>
  );
}

const STATUS_CLASS: Record<string, string> = {
  FREE: 'border-access/40 bg-background hover:bg-access/10',
  BOOKED: 'bg-muted text-muted-foreground line-through',
  BLOCKED: 'bg-red-50 text-red-800',
  PAST: 'bg-muted/50 text-muted-foreground',
  FULL: 'bg-amber-50 text-amber-900',
};

/**
 * The doctor's slots on a date, session by session (spec W2 note 5). Only FREE slots can be chosen; the others say why
 * (booked, leave, over, session full) in words as well as colour.
 */
export function SlotGrid({
  grid,
  selected,
  onSelect,
}: {
  grid: OpdSlotGrid;
  selected: string | null;
  onSelect: (time: string) => void;
}) {
  const { t } = useTranslation();
  if (grid.onLeave) return <p className="rounded-md bg-red-50 p-4 text-red-800">{t('opd.slots.onLeave')}</p>;
  if (grid.sessions.length === 0)
    return <p className="rounded-md bg-muted p-4 text-muted-foreground">{t('opd.slots.noSession')}</p>;
  return (
    <div className="space-y-4">
      {grid.sessions.map((s) => (
        <section
          key={s.id}
          aria-label={`${time12(s.startTime)} – ${time12(s.endTime)}`}
          className="space-y-2"
        >
          <p className="text-sm text-muted-foreground">
            {time12(s.startTime)} – {time12(s.endTime)}
            {s.room ? ` · ${t('opd.room', { room: s.room })}` : ''} ·{' '}
            {t('opd.slots.booked', { booked: s.booked, max: s.maxPatients })}
            {s.kind === 'EXTRA' ? ` · ${t('opd.slots.extra')}` : ''}
          </p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2">
            {s.slots.map((slot) => {
              const free = slot.status === 'FREE';
              const isSelected = free && slot.time === selected;
              return (
                <button
                  key={slot.time}
                  type="button"
                  disabled={!free}
                  aria-pressed={free ? isSelected : undefined}
                  aria-label={`${time12(slot.time)} ${t(`opd.slots.status.${slot.status}`)}`}
                  onClick={() => onSelect(slot.time)}
                  className={cn(
                    'min-h-11 rounded-md border px-2 text-sm tabular-nums',
                    'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                    STATUS_CLASS[slot.status],
                    isSelected && 'border-access bg-access text-white hover:bg-access',
                  )}
                >
                  {time12(slot.time)}
                  {!free && <span className="block text-[11px]">{t(`opd.slots.status.${slot.status}`)}</span>}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
