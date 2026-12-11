import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { OpdAppointment } from '@/api/generated/model';
import { useGetOpdSlots, useRescheduleOpdAppointment } from '@/api/generated/opd/opd';
import { problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { DateStrip, SlotGrid } from './SlotGrid';
import { opdError, showDate, time12 } from './utils';

/** Move a booking to another free slot of the same doctor (the audit keeps the old time). */
export function RescheduleDialog({
  appointment,
  windowDays,
  onClose,
  onDone,
}: {
  appointment: OpdAppointment;
  windowDays: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(appointment.date);
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slots = useGetOpdSlots(appointment.doctor.id, { date });
  const save = useRescheduleOpdAppointment();
  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('opd.reschedule.title')}</DialogTitle>
          <DialogDescription>
            {t('opd.reschedule.description', {
              name: appointment.patient.fullName,
              date: showDate(appointment.date),
              time: time12(appointment.slotTime),
            })}
          </DialogDescription>
        </DialogHeader>
        <DateStrip
          value={date}
          days={windowDays}
          onChange={(d) => {
            setDate(d);
            setSlot(null);
          }}
        />
        <div className="max-h-[50vh] overflow-y-auto">
          {slots.data ? (
            <SlotGrid grid={slots.data} selected={slot} onSelect={setSlot} />
          ) : (
            <Skeleton className="h-32 w-full" />
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" disabled={save.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            className="min-h-11"
            disabled={!slot || save.isPending}
            onClick={() =>
              slot &&
              save.mutate(
                { id: appointment.id, data: { date, slotTime: slot } },
                {
                  onSuccess: (a) => {
                    toast.success(
                      t('opd.reschedule.done', { date: showDate(a.date), time: time12(a.slotTime) }),
                    );
                    onDone();
                  },
                  onError: (err) => {
                    const p = problemOf(err);
                    setError(opdError(t, err, { times: (p?.nextFree ?? []).map(time12).join(', ') }));
                    if (p?.code === 'SLOT_TAKEN') {
                      setSlot(null);
                      void slots.refetch();
                    }
                  },
                },
              )
            }
          >
            {slot ? t('opd.reschedule.confirm', { time: time12(slot) }) : t('opd.book.pickSlot')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
