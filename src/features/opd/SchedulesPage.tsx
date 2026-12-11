import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarClock, CalendarOff, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import type { OpdSchedule, OpdScheduleException } from '@/api/generated/model';
import {
  useCreateOpdSchedule,
  useCreateOpdScheduleException,
  useDeactivateOpdSchedule,
  useDeactivateOpdScheduleException,
  useListOpdScheduleExceptions,
  useListOpdSchedules,
  useUpdateOpdSchedule,
} from '@/api/generated/opd/opd';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { FormSheet, SheetForm } from '@/features/admin/masters/SheetForm';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { DoctorPicker } from './DoctorPicker';
import { opdError, showDate, time12, todayIST, useRefreshOpd } from './utils';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const END = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

const sessionSchema = z
  .object({
    weekday: z.number({ error: 'opd.schedules.badNumber' }).int().min(1).max(7),
    startTime: z.string().regex(HHMM, 'opd.schedules.badTime'),
    endTime: z.string().regex(END, 'opd.schedules.badTime'),
    slotMinutes: z
      .number({ error: 'opd.schedules.badNumber' })
      .int()
      .min(5, 'opd.schedules.badSlot')
      .max(60, 'opd.schedules.badSlot'),
    maxPatients: z
      .number({ error: 'opd.schedules.badNumber' })
      .int()
      .min(1, 'opd.schedules.badMax')
      .max(500, 'opd.schedules.badMax'),
    room: z.string().trim().max(20),
  })
  .refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: 'opd.schedules.endAfterStart' });
type SessionIn = z.input<typeof sessionSchema>;
type SessionOut = z.output<typeof sessionSchema>;

const exceptionSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'opd.schedules.badDate'),
    type: z.enum(['LEAVE', 'EXTRA_SESSION']),
    startTime: z.string(),
    endTime: z.string(),
    slotMinutes: z.number({ error: 'opd.schedules.badNumber' }).int().min(5).max(60),
    maxPatients: z.number({ error: 'opd.schedules.badNumber' }).int().min(1).max(500),
    room: z.string().trim().max(20),
    reason: z.string().trim().min(3, 'opd.schedules.reasonShort').max(500),
  })
  .superRefine((v, ctx) => {
    const partOfDay = v.startTime || v.endTime;
    if (v.type === 'EXTRA_SESSION' || partOfDay) {
      if (!HHMM.test(v.startTime))
        ctx.addIssue({ code: 'custom', path: ['startTime'], message: 'opd.schedules.badTime' });
      if (!END.test(v.endTime))
        ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'opd.schedules.badTime' });
      else if (v.endTime <= v.startTime)
        ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'opd.schedules.endAfterStart' });
    }
  });
type ExceptionIn = z.input<typeof exceptionSchema>;
type ExceptionOut = z.output<typeof exceptionSchema>;

function SessionForm({
  doctorId,
  item,
  onDone,
}: {
  doctorId: string;
  item?: OpdSchedule;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefreshOpd();
  const create = useCreateOpdSchedule();
  const update = useUpdateOpdSchedule();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SessionIn, unknown, SessionOut>({
    resolver: zodResolver(sessionSchema),
    defaultValues: {
      weekday: item?.weekday ?? 1,
      startTime: item?.startTime ?? '09:00',
      endTime: item?.endTime ?? '13:00',
      slotMinutes: item?.slotMinutes ?? 10,
      maxPatients: item?.maxPatients ?? 24,
      room: item?.room ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const body = { ...v, room: v.room || null };
    try {
      if (item) await update.mutateAsync({ id: item.id, data: body });
      else await create.mutateAsync({ data: { doctorId, ...body } });
      toast.success(t('opd.schedules.saved'));
      await refresh();
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { SCHEDULE_OVERLAP: ['startTime', 'opd.errors.SCHEDULE_OVERLAP'] },
          fields: {
            weekday: true,
            startTime: true,
            endTime: true,
            slotMinutes: true,
            maxPatients: true,
            room: true,
          },
        }),
      );
    }
  });
  return (
    <SheetForm
      title={item ? t('opd.schedules.editSession') : t('opd.schedules.addSession')}
      description={t('opd.schedules.sessionHint')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <FormField id="s-weekday" label={t('opd.schedules.weekday')} error={errors.weekday}>
        <NativeSelect
          id="s-weekday"
          autoFocus
          {...form.register('weekday', { valueAsNumber: true })}
          options={WEEKDAYS.map((d) => [String(d), t(`opd.weekdays.${d}`)])}
        />
      </FormField>
      <div className="grid grid-cols-2 gap-4">
        <FormField id="s-start" label={t('opd.schedules.start')} error={errors.startTime}>
          <Input id="s-start" type="time" className="h-11" {...form.register('startTime')} />
        </FormField>
        <FormField id="s-end" label={t('opd.schedules.end')} error={errors.endTime}>
          <Input id="s-end" type="time" className="h-11" {...form.register('endTime')} />
        </FormField>
        <FormField id="s-slot" label={t('opd.schedules.slotMinutes')} error={errors.slotMinutes}>
          <Input
            id="s-slot"
            type="number"
            inputMode="numeric"
            className="h-11"
            {...form.register('slotMinutes', { valueAsNumber: true })}
          />
        </FormField>
        <FormField
          id="s-max"
          label={t('opd.schedules.maxPatients')}
          error={errors.maxPatients}
          hint={t('opd.schedules.maxHint')}
        >
          <Input
            id="s-max"
            type="number"
            inputMode="numeric"
            className="h-11"
            {...form.register('maxPatients', { valueAsNumber: true })}
          />
        </FormField>
      </div>
      <FormField id="s-room" label={t('opd.schedules.room')} error={errors.room}>
        <Input id="s-room" className="h-11" {...form.register('room')} />
      </FormField>
    </SheetForm>
  );
}

function ExceptionForm({ doctorId, onDone }: { doctorId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefreshOpd();
  const create = useCreateOpdScheduleException();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ExceptionIn, unknown, ExceptionOut>({
    resolver: zodResolver(exceptionSchema),
    defaultValues: {
      date: todayIST(),
      type: 'LEAVE',
      startTime: '',
      endTime: '',
      slotMinutes: 10,
      maxPatients: 20,
      room: '',
      reason: '',
    },
  });
  const type = useWatch({ control: form.control, name: 'type' });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const times = v.startTime ? { startTime: v.startTime, endTime: v.endTime } : {};
    const extra =
      v.type === 'EXTRA_SESSION'
        ? { slotMinutes: v.slotMinutes, maxPatients: v.maxPatients, room: v.room || null }
        : {};
    try {
      await create.mutateAsync({
        data: { doctorId, date: v.date, type: v.type, reason: v.reason, ...times, ...extra },
      });
      toast.success(t('opd.schedules.saved'));
      await refresh();
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: {
            DATE_IN_PAST: ['date', 'opd.errors.DATE_IN_PAST'],
            SCHEDULE_OVERLAP: ['startTime', 'opd.errors.SCHEDULE_OVERLAP'],
          },
          fields: { date: true, startTime: true, endTime: true, reason: true },
        }),
      );
    }
  });
  return (
    <SheetForm
      title={t('opd.schedules.addException')}
      description={t('opd.schedules.exceptionHint')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <div className="grid grid-cols-2 gap-4">
        <FormField id="x-type" label={t('opd.schedules.type')} error={errors.type}>
          <NativeSelect
            id="x-type"
            autoFocus
            {...form.register('type')}
            options={[
              ['LEAVE', t('opd.exceptionType.LEAVE')],
              ['EXTRA_SESSION', t('opd.exceptionType.EXTRA_SESSION')],
            ]}
          />
        </FormField>
        <FormField id="x-date" label={t('opd.date')} error={errors.date}>
          <Input id="x-date" type="date" className="h-11" {...form.register('date')} />
        </FormField>
        <FormField
          id="x-start"
          label={t('opd.schedules.start')}
          error={errors.startTime}
          hint={type === 'LEAVE' ? t('opd.schedules.wholeDayHint') : undefined}
        >
          <Input id="x-start" type="time" className="h-11" {...form.register('startTime')} />
        </FormField>
        <FormField id="x-end" label={t('opd.schedules.end')} error={errors.endTime}>
          <Input id="x-end" type="time" className="h-11" {...form.register('endTime')} />
        </FormField>
        {type === 'EXTRA_SESSION' && (
          <>
            <FormField id="x-slot" label={t('opd.schedules.slotMinutes')} error={errors.slotMinutes}>
              <Input
                id="x-slot"
                type="number"
                inputMode="numeric"
                className="h-11"
                {...form.register('slotMinutes', { valueAsNumber: true })}
              />
            </FormField>
            <FormField id="x-max" label={t('opd.schedules.maxPatients')} error={errors.maxPatients}>
              <Input
                id="x-max"
                type="number"
                inputMode="numeric"
                className="h-11"
                {...form.register('maxPatients', { valueAsNumber: true })}
              />
            </FormField>
          </>
        )}
      </div>
      {type === 'EXTRA_SESSION' && (
        <FormField id="x-room" label={t('opd.schedules.room')} error={errors.room}>
          <Input id="x-room" className="h-11" {...form.register('room')} />
        </FormField>
      )}
      <FormField id="x-reason" label={t('opd.schedules.reason')} error={errors.reason}>
        <Input id="x-reason" className="h-11" {...form.register('reason')} />
      </FormField>
    </SheetForm>
  );
}

const timeRange = (start: string | null, end: string | null) =>
  start && end ? `${time12(start)} – ${time12(end)}` : null;

/** /opd/schedules (admin): each doctor's weekly OPD sessions, plus leave and extra sessions on given dates. */
export function SchedulesPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const doctorId = params.get('doctorId') ?? '';
  const departmentId = params.get('departmentId') ?? '';
  const refresh = useRefreshOpd();
  const schedules = useListOpdSchedules({ doctorId }, { query: { enabled: !!doctorId } });
  const exceptions = useListOpdScheduleExceptions({ doctorId }, { query: { enabled: !!doctorId } });
  const offSession = useDeactivateOpdSchedule();
  const offException = useDeactivateOpdScheduleException();
  const [sheet, setSheet] = useState<{ kind: 'session'; item?: OpdSchedule } | { kind: 'exception' } | null>(
    null,
  );
  const [removing, setRemoving] = useState<
    { kind: 'session'; item: OpdSchedule } | { kind: 'exception'; item: OpdScheduleException } | null
  >(null);

  const sessions = (schedules.data?.items ?? [])
    .filter((s) => s.isActive)
    .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  const upcoming = (exceptions.data?.items ?? []).filter((e) => e.isActive);

  const remove = () => {
    if (!removing) return;
    const m = removing.kind === 'session' ? offSession : offException;
    m.mutate(
      { id: removing.item.id },
      {
        onSuccess: () => {
          toast.success(t('opd.schedules.removed'));
          setRemoving(null);
          void refresh();
        },
        onError: (err) => toast.error(opdError(t, err)),
      },
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('opd.schedules.title')} description={t('opd.schedules.description')} />
      <DoctorPicker
        departmentId={departmentId}
        doctorId={doctorId}
        onDepartment={(id) => setParams(id ? { departmentId: id } : {}, { replace: true })}
        onDoctor={(d) =>
          setParams(
            { ...(departmentId ? { departmentId } : {}), ...(d ? { doctorId: d.id } : {}) },
            { replace: true },
          )
        }
      />
      {!doctorId ? (
        <EmptyState icon={CalendarClock} title={t('opd.chooseDoctor')} />
      ) : (
        <>
          <section aria-label={t('opd.schedules.weekly')} className="space-y-2 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{t('opd.schedules.weekly')}</h2>
              <Button className="min-h-11" onClick={() => setSheet({ kind: 'session' })}>
                <Plus aria-hidden />
                {t('opd.schedules.addSession')}
              </Button>
            </div>
            {schedules.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : schedules.isError ? (
              <ErrorState error={schedules.error} onRetry={() => void schedules.refetch()} />
            ) : sessions.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('opd.schedules.weekday')}</TableHead>
                    <TableHead>{t('opd.schedules.time')}</TableHead>
                    <TableHead>{t('opd.schedules.slotMinutes')}</TableHead>
                    <TableHead>{t('opd.schedules.maxPatients')}</TableHead>
                    <TableHead>{t('opd.schedules.room')}</TableHead>
                    <TableHead className="text-right">{t('common.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sessions.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell>{t(`opd.weekdays.${s.weekday}`)}</TableCell>
                      <TableCell>{timeRange(s.startTime, s.endTime)}</TableCell>
                      <TableCell>{s.slotMinutes}</TableCell>
                      <TableCell>{s.maxPatients}</TableCell>
                      <TableCell>{s.room ?? '—'}</TableCell>
                      <TableCell className="space-x-1 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-10"
                          onClick={() => setSheet({ kind: 'session', item: s })}
                        >
                          {t('common.edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-10"
                          onClick={() => setRemoving({ kind: 'session', item: s })}
                        >
                          {t('opd.schedules.remove')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground">{t('opd.schedules.noSessions')}</p>
            )}
          </section>

          <section aria-label={t('opd.schedules.exceptions')} className="space-y-2 rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{t('opd.schedules.exceptions')}</h2>
              <Button variant="outline" className="min-h-11" onClick={() => setSheet({ kind: 'exception' })}>
                <CalendarOff aria-hidden />
                {t('opd.schedules.addException')}
              </Button>
            </div>
            {exceptions.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : exceptions.isError ? (
              <ErrorState error={exceptions.error} onRetry={() => void exceptions.refetch()} />
            ) : upcoming.length ? (
              <ul className="divide-y">
                {upcoming.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
                    <span className="w-28">{showDate(e.date)}</span>
                    <span className="font-medium">{t(`opd.exceptionType.${e.type}`)}</span>
                    <span className="text-muted-foreground">
                      {timeRange(e.startTime, e.endTime) ?? t('opd.schedules.wholeDay')}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{e.reason}</span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-10"
                      onClick={() => setRemoving({ kind: 'exception', item: e })}
                    >
                      {t('opd.schedules.remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('opd.schedules.noExceptions')}</p>
            )}
          </section>
        </>
      )}

      <FormSheet open={!!sheet} onOpenChange={(o) => !o && setSheet(null)}>
        {sheet?.kind === 'session' && (
          <SessionForm doctorId={doctorId} item={sheet.item} onDone={() => setSheet(null)} />
        )}
        {sheet?.kind === 'exception' && <ExceptionForm doctorId={doctorId} onDone={() => setSheet(null)} />}
      </FormSheet>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('opd.schedules.removeTitle')}
        description={t('opd.schedules.removeText')}
        confirmLabel={t('opd.schedules.remove')}
        destructive
        pending={offSession.isPending || offException.isPending}
        onConfirm={remove}
      />
    </div>
  );
}
