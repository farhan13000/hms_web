import { CalendarCheck, Footprints, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import type { OpdAppointment, OpdVisitWithPosition } from '@/api/generated/model';
import {
  useBookOpdAppointment,
  useCancelOpdAppointment,
  useCheckInOpdAppointment,
  useCreateOpdWalkIn,
  useGetOpdSlots,
  useListOpdAppointments,
} from '@/api/generated/opd/opd';
import { useGetPatient } from '@/api/generated/patients/patients';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { PatientBanner } from '@/components/hms/PatientBanner';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { CheckInDialog, type Flag } from './CheckInDialog';
import { DoctorPicker } from './DoctorPicker';
import { useOpdDoctors } from './useOpdDoctors';
import { FeeHint, PatientPicker } from './PatientPicker';
import { RescheduleDialog } from './RescheduleDialog';
import { DateStrip, SlotGrid } from './SlotGrid';
import { TokenSlipDialog } from './TokenSlip';
import { appointmentTone, opdError, showDate, time12, todayIST, useRefreshOpd } from './utils';

/** Booking window shown in the date strip; the API checks the hospital's own setting (opd.bookingWindowDays). */
const WINDOW_DAYS = 30;

type Dialog =
  | { kind: 'checkIn'; appointment: OpdAppointment }
  | { kind: 'walkIn' }
  | { kind: 'cancel'; appointment: OpdAppointment }
  | { kind: 'reschedule'; appointment: OpdAppointment }
  | null;

/**
 * /opd, the OPD front desk (spec W2 + W3): patient, doctor and date; the slot grid to book (F4); the doctor's
 * appointments that day to check in (F6), reschedule or cancel; walk-ins; the token slip after every check-in.
 */
export function FrontDeskPage() {
  const { t } = useTranslation();
  const formId = useId();
  const [params, setParams] = useSearchParams();
  const patientId = params.get('patientId') ?? '';
  const doctorId = params.get('doctorId') ?? '';
  const departmentId = params.get('departmentId') ?? '';
  const date = params.get('date') ?? todayIST();
  const set = (changes: Record<string, string>) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        for (const [k, v] of Object.entries(changes)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );

  const canRegister = usePermission('opd.register');
  const refresh = useRefreshOpd();
  const patient = useGetPatient(patientId, { query: { enabled: !!patientId, retry: false } });
  const { doctors } = useOpdDoctors(departmentId);
  const doctor = doctors.find((d) => d.id === doctorId) ?? null;
  const slots = useGetOpdSlots(doctorId, { date }, { query: { enabled: !!doctorId } });
  const appointments = useListOpdAppointments({ date, doctorId }, { query: { enabled: !!doctorId } });

  // The chosen slot and the booking error belong to one doctor + date + patient; changing any of them clears both.
  const context = `${doctorId}|${date}|${patientId}`;
  const [picked, setPicked] = useState<{ context: string; slot: string | null; error: string | null }>({
    context,
    slot: null,
    error: null,
  });
  const slot = picked.context === context ? picked.slot : null;
  const bookError = picked.context === context ? picked.error : null;
  const setSlot = (s: string | null) => setPicked({ context, slot: s, error: null });
  const setBookError = (error: string | null) =>
    setPicked((p) => ({ context, slot: p.context === context ? p.slot : null, error }));
  const [type, setType] = useState<'NEW' | 'FOLLOW_UP'>('NEW');
  const [source, setSource] = useState<'COUNTER' | 'PHONE'>('COUNTER');
  const [bookKey, setBookKey] = useState(() => crypto.randomUUID());
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogKey, setDialogKey] = useState(() => crypto.randomUUID());
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [slip, setSlip] = useState<OpdVisitWithPosition | null>(null);

  const open = (d: Dialog) => {
    setDialogKey(crypto.randomUUID()); // one Idempotency-Key per dialog opening
    setDialogError(null);
    setDialog(d);
  };
  const close = () => setDialog(null);

  const book = useBookOpdAppointment();
  const checkIn = useCheckInOpdAppointment();
  const walkIn = useCreateOpdWalkIn();
  const cancel = useCancelOpdAppointment();

  const today = date === todayIST();
  const live = patient.data && !patient.isError ? patient.data : null;
  const myBooking = appointments.data?.items.find((a) => a.patient.id === patientId && a.status === 'BOOKED');

  const doBook = () => {
    if (!live || !doctor || !slot || book.isPending) return;
    setBookError(null);
    book.mutate(
      {
        headers: { 'Idempotency-Key': bookKey },
        data: { patientId: live.id, doctorId: doctor.id, date, slotTime: slot, type, source },
      },
      {
        onSuccess: (a) => {
          toast.success(t('opd.book.done', { time: time12(a.slotTime), date: showDate(a.date) }));
          setBookKey(crypto.randomUUID());
          setSlot(null);
          void refresh();
        },
        onError: (err) => {
          const p = problemOf(err);
          setBookError(opdError(t, err, { times: (p?.nextFree ?? []).map(time12).join(', ') }));
          if (p?.code === 'SLOT_TAKEN') {
            setPicked((s) => ({ ...s, slot: null }));
            void refresh();
          }
        },
      },
    );
  };

  const doCheckIn = (appointment: OpdAppointment, flags: Flag[]) =>
    checkIn.mutate(
      { id: appointment.id, headers: { 'Idempotency-Key': dialogKey }, data: { priorityFlags: flags } },
      {
        onSuccess: (visit) => {
          close();
          setSlip(visit);
          void refresh();
        },
        onError: (err) => setDialogError(opdError(t, err)),
      },
    );

  const doWalkIn = (flags: Flag[]) => {
    if (!live || !doctor) return;
    walkIn.mutate(
      {
        headers: { 'Idempotency-Key': dialogKey },
        data: { patientId: live.id, doctorId: doctor.id, priorityFlags: flags },
      },
      {
        onSuccess: (visit) => {
          close();
          setSlip(visit);
          void refresh();
        },
        onError: (err) => {
          const p = problemOf(err);
          const booked = appointments.data?.items.find((a) => a.id === p?.appointmentId);
          if (p?.code === 'APPOINTMENT_EXISTS' && booked) {
            open({ kind: 'checkIn', appointment: booked }); // check in the booking instead
            toast.info(t('opd.errors.APPOINTMENT_EXISTS'));
          } else {
            setDialogError(opdError(t, err));
            void refresh(); // a booking made elsewhere shows up in the list
          }
        },
      },
    );
  };

  // F4 books the chosen slot; F6 checks in the patient's booking today (or starts a walk-in).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || slip || !canRegister) return;
      if (e.key === 'F4') {
        e.preventDefault();
        doBook();
      } else if (e.key === 'F6' && today && live && doctor) {
        e.preventDefault();
        open(myBooking ? { kind: 'checkIn', appointment: myBooking } : { kind: 'walkIn' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const merged = problemOf(patient.error);

  return (
    <div className="space-y-4">
      <PageHeader title={t('opd.desk.title')} description={t('opd.desk.description')} />

      {/* 1. patient */}
      <div className="space-y-2">
        {!patientId ? (
          <PatientPicker onPick={(id) => set({ patientId: id })} />
        ) : patient.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : merged?.code === 'PATIENT_MERGED' && merged.survivor ? (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-md bg-amber-50 p-4 text-amber-900"
          >
            {t('opd.patient.merged', { uhid: merged.survivor.uhid })}
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => set({ patientId: merged.survivor!.id })}
            >
              {t('opd.patient.useSurvivor')}
            </Button>
          </div>
        ) : live ? (
          <PatientBanner
            patient={live}
            actions={
              <Button variant="outline" className="min-h-11" onClick={() => set({ patientId: '' })}>
                <X aria-hidden />
                {t('opd.patient.change')}
              </Button>
            }
          />
        ) : (
          <ErrorState error={patient.error} onRetry={() => void patient.refetch()} />
        )}
      </div>

      {/* 2. doctor and date */}
      <section aria-label={t('opd.doctorAndDate')} className="space-y-3 rounded-lg border p-4">
        <DoctorPicker
          departmentId={departmentId}
          doctorId={doctorId}
          onDepartment={(id) => set({ departmentId: id })}
          onDoctor={(d) => set({ doctorId: d?.id ?? '' })}
        />
        {live && doctor && <FeeHint patientId={live.id} doctor={doctor} />}
        <DateStrip value={date} days={WINDOW_DAYS} onChange={(d) => set({ date: d })} />
      </section>

      {!doctorId ? (
        <EmptyState
          icon={CalendarCheck}
          title={t('opd.chooseDoctor')}
          description={t('opd.chooseDoctorHint')}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
          {/* 3. slots and booking */}
          <section aria-label={t('opd.slots.title')} className="space-y-3 rounded-lg border p-4">
            <h2 className="text-lg font-semibold">
              {t('opd.slots.title')} · {showDate(date)}
            </h2>
            {slots.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : slots.isError ? (
              <ErrorState error={slots.error} onRetry={() => void slots.refetch()} />
            ) : slots.data ? (
              <SlotGrid grid={slots.data} selected={slot} onSelect={setSlot} />
            ) : null}
            <Can permission="opd.register">
              <div className="flex flex-wrap items-end gap-3 border-t pt-3">
                <Field className="w-40">
                  <FieldLabel htmlFor={`${formId}-type`}>{t('opd.book.type')}</FieldLabel>
                  <NativeSelect
                    id={`${formId}-type`}
                    value={type}
                    onChange={(e) => setType(e.target.value as 'NEW' | 'FOLLOW_UP')}
                    options={[
                      ['NEW', t('opd.type.NEW')],
                      ['FOLLOW_UP', t('opd.type.FOLLOW_UP')],
                    ]}
                  />
                </Field>
                <Field className="w-40">
                  <FieldLabel htmlFor={`${formId}-source`}>{t('opd.book.source')}</FieldLabel>
                  <NativeSelect
                    id={`${formId}-source`}
                    value={source}
                    onChange={(e) => setSource(e.target.value as 'COUNTER' | 'PHONE')}
                    options={[
                      ['COUNTER', t('opd.source.COUNTER')],
                      ['PHONE', t('opd.source.PHONE')],
                    ]}
                  />
                </Field>
                <Button className="min-h-11" disabled={!live || !slot || book.isPending} onClick={doBook}>
                  <CalendarCheck aria-hidden />
                  {slot ? t('opd.book.button', { time: time12(slot) }) : t('opd.book.pickSlot')}
                  <kbd className="ml-1 rounded bg-primary-foreground/20 px-1 text-xs">F4</kbd>
                </Button>
                {today && (
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!live}
                    onClick={() =>
                      open(myBooking ? { kind: 'checkIn', appointment: myBooking } : { kind: 'walkIn' })
                    }
                  >
                    <Footprints aria-hidden />
                    {myBooking ? t('opd.checkIn.button') : t('opd.walkIn.button')}
                    <kbd className="ml-1 rounded bg-muted px-1 text-xs">F6</kbd>
                  </Button>
                )}
              </div>
              {!live && <p className="text-sm text-muted-foreground">{t('opd.book.needPatient')}</p>}
              {bookError && (
                <p role="alert" className="text-sm text-destructive">
                  {bookError}
                </p>
              )}
            </Can>
          </section>

          {/* 4. the day's appointments */}
          <section aria-label={t('opd.list.title')} className="space-y-2 rounded-lg border p-4">
            <h2 className="text-lg font-semibold">{t('opd.list.title')}</h2>
            {appointments.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : appointments.isError ? (
              <ErrorState error={appointments.error} onRetry={() => void appointments.refetch()} />
            ) : appointments.data?.items.length ? (
              <ul className="divide-y">
                {appointments.data.items.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="w-20 font-mono tabular-nums">{time12(a.slotTime)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{a.patient.fullName}</span>
                      <span className="block font-mono text-xs text-muted-foreground">{a.patient.uhid}</span>
                    </span>
                    <StatusBadge tone={appointmentTone[a.status] ?? 'neutral'}>
                      {t(`opd.appointmentStatus.${a.status}`)}
                      {a.token ? ` · ${a.token}` : ''}
                    </StatusBadge>
                    {a.status === 'BOOKED' && (
                      <Can permission="opd.register">
                        <div className="flex gap-1">
                          {today && (
                            <Button
                              size="sm"
                              className="min-h-10"
                              onClick={() => open({ kind: 'checkIn', appointment: a })}
                            >
                              {t('opd.checkIn.button')}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-10"
                            onClick={() => open({ kind: 'reschedule', appointment: a })}
                          >
                            {t('opd.reschedule.button')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="min-h-10"
                            onClick={() => open({ kind: 'cancel', appointment: a })}
                          >
                            {t('opd.cancel.button')}
                          </Button>
                        </div>
                      </Can>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('opd.list.empty')}</p>
            )}
          </section>
        </div>
      )}

      <CheckInDialog
        key={dialogKey}
        open={dialog?.kind === 'checkIn' || dialog?.kind === 'walkIn'}
        title={dialog?.kind === 'checkIn' ? t('opd.checkIn.title') : t('opd.walkIn.title')}
        description={
          dialog?.kind === 'checkIn'
            ? t('opd.checkIn.description', {
                name: dialog.appointment.patient.fullName,
                time: time12(dialog.appointment.slotTime),
              })
            : t('opd.walkIn.description', { name: live?.fullName ?? '', doctor: doctor?.name ?? '' })
        }
        confirmLabel={dialog?.kind === 'checkIn' ? t('opd.checkIn.confirm') : t('opd.walkIn.confirm')}
        pending={checkIn.isPending || walkIn.isPending}
        error={dialogError}
        onCancel={close}
        onConfirm={(flags) =>
          dialog?.kind === 'checkIn' ? doCheckIn(dialog.appointment, flags) : doWalkIn(flags)
        }
      />
      <ReasonDialog
        open={dialog?.kind === 'cancel'}
        onOpenChange={(o) => !o && close()}
        title={t('opd.cancel.title')}
        description={
          dialog?.kind === 'cancel'
            ? t('opd.cancel.description', {
                name: dialog.appointment.patient.fullName,
                time: time12(dialog.appointment.slotTime),
              })
            : undefined
        }
        confirmLabel={t('opd.cancel.confirm')}
        minLength={3}
        pending={cancel.isPending}
        onConfirm={(reason) => {
          if (dialog?.kind !== 'cancel') return;
          cancel.mutate(
            { id: dialog.appointment.id, data: { reason } },
            {
              onSuccess: () => {
                toast.success(t('opd.cancel.done'));
                close();
                void refresh();
              },
              onError: (err) => toast.error(opdError(t, err)),
            },
          );
        }}
      />
      {dialog?.kind === 'reschedule' && (
        <RescheduleDialog
          appointment={dialog.appointment}
          windowDays={WINDOW_DAYS}
          onClose={close}
          onDone={() => {
            close();
            void refresh();
          }}
        />
      )}
      <TokenSlipDialog visit={slip} onClose={() => setSlip(null)} />
    </div>
  );
}
