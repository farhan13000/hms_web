// Laboratory (W15): pieces the lab screens share: the lab tabs, flag / status badges, tube chips, the patient line,
// the password e-sign dialog, the critical call dialog and the tube label sheet.
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { toast } from 'sonner';
import { AlertTriangle, Phone } from 'lucide-react';
import {
  useLabCriticalPending,
  useLabResultCriticalCalls,
  useLogLabCriticalCall,
} from '@/api/generated/lab/lab';
import type { LabCriticalPending, LabOrder, LabOrderPatient, LabSample } from '@/api/generated/model';
import { usePermission, usePermissions } from '@/auth/usePermission';
import { Barcode } from '@/components/hms/Barcode';
import { PasswordInput } from '@/components/hms/PasswordInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { criticalCallSchema, type CriticalCallForm } from './schemas';
import {
  FLAG_TONE,
  PRIORITY_TONE,
  TUBE_COLOUR,
  invalidateLab,
  labErrorText,
  minutesSince,
  type Container,
  type Flag,
  type Priority,
} from './utils';

const TABS: { path: string; key: string; anyOf: string[]; end?: boolean }[] = [
  { path: '/lab', key: 'home', anyOf: ['lab.view'], end: true },
  { path: '/lab/collection', key: 'collection', anyOf: ['lab.sample.collect'] },
  { path: '/lab/receive', key: 'receive', anyOf: ['lab.sample.receive'] },
  { path: '/lab/bench', key: 'bench', anyOf: ['lab.result.enter', 'lab.result.verify'] },
  { path: '/lab/authorise', key: 'authorise', anyOf: ['lab.result.authorise'] },
  { path: '/lab/qc', key: 'qc', anyOf: ['lab.qc.enter', 'lab.qc.manage'] },
  { path: '/lab/masters', key: 'masters', anyOf: ['lab.master.manage'] },
];

/** The lab screens as one row of tabs (links), each shown only with its permission. */
export function LabNav() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('lab.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
      {TABS.filter((tab) => tab.anyOf.some(has)).map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          end={tab.end}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              isActive
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {t(`lab.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}

/** L / H / LL / HH / A as a coloured badge; nothing for a normal result. */
export function FlagBadge({ flag }: { flag: Flag }) {
  const { t } = useTranslation();
  if (flag === 'N') return null;
  return (
    <StatusBadge tone={FLAG_TONE[flag]}>
      <span aria-hidden>{flag}</span>
      <span className="sr-only">{t(`lab.flag.${flag}`)}</span>
    </StatusBadge>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useTranslation();
  if (priority === 'ROUTINE') return null;
  return <StatusBadge tone={PRIORITY_TONE[priority]}>{t(`lab.priority.${priority}`)}</StatusBadge>;
}

/** A tube: its cap colour, the container and, when given, its sample number. */
export function TubeChip({ container, sampleNo }: { container: Container; sampleNo?: string }) {
  const { t } = useTranslation();
  const c = TUBE_COLOUR[container];
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className="inline-block size-4 shrink-0 rounded-full border border-black/30"
        style={{ backgroundColor: c.css }}
        aria-hidden
      />
      <span>
        {t(`lab.container.${container}`)} · {t(`lab.colour.${c.key}`)}
      </span>
      {sampleNo && <span className="font-mono text-sm">{sampleNo}</span>}
    </span>
  );
}

/** Name, UHID, age / sex and bed: the two identifiers the phlebotomist confirms aloud (spec W1). */
export function PatientLine({
  patient,
  bed,
  className,
}: {
  patient: LabOrderPatient;
  bed?: LabOrder['bed'];
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-3 gap-y-1', className)}>
      <span className="font-semibold">{patient.fullName}</span>
      <span className="font-mono text-sm">{patient.uhid}</span>
      <span className="text-sm text-muted-foreground">
        {patient.ageYears !== null
          ? t('lab.ageSex', { age: patient.ageYears, sex: patient.gender })
          : patient.gender}
      </span>
      {bed && (
        <span className="text-sm text-muted-foreground">
          {bed.wardName} · {bed.code}
        </span>
      )}
    </p>
  );
}

/**
 * The pathologist signs by typing their own password again (spec W5 "digital signature"). A wrong password comes
 * back from the API as SIGNATURE_INVALID and is shown in the dialog. `extra` holds fields above the password
 * (amendment value and reason).
 */
export function ESignDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  pending,
  error,
  onSign,
  extra,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  pending: boolean;
  error?: string;
  onSign: (password: string) => void;
  extra?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [password, setPassword] = useState('');
  // forget the password whenever the dialog closes, however it was closed (React's "reset state on prop change")
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setPassword('');
  }
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      submitLabel={submitLabel}
      pending={pending}
      onSubmit={() => password && onSign(password)}
    >
      {extra}
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor={id}>{t('lab.esign.password')}</FieldLabel>
        <PasswordInput
          id={id}
          autoFocus={!extra}
          autoComplete="current-password"
          value={password}
          aria-invalid={!!error || undefined}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className="text-sm text-muted-foreground">{t('lab.esign.hint')}</p>
        {error && <FieldError>{error}</FieldError>}
      </Field>
    </FormDialog>
  );
}

/**
 * Records the call about a critical result (spec W5 / BR-08): who was told, their role and phone, when, and that
 * they read the value back. The calls already logged are listed. Read-back is required.
 */
export function CriticalCallDialog({
  open,
  onOpenChange,
  result,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: { id: string; test: string; display: string; unit: string | null; enteredAt: string } | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const calls = useLabResultCriticalCalls(result?.id ?? '', { query: { enabled: open && !!result } });
  const log = useLogLabCriticalCall();
  const form = useForm<CriticalCallForm>({
    resolver: zodResolver(criticalCallSchema),
    defaultValues: { informedTo: '', role: 'Doctor', phone: '', readBack: false, note: '' },
  });
  useEffect(() => {
    if (open) form.reset({ informedTo: '', role: 'Doctor', phone: '', readBack: false, note: '' });
  }, [open, form]);
  const { errors } = form.formState;
  const readBack = useWatch({ control: form.control, name: 'readBack' });
  const submit = form.handleSubmit((v) => {
    if (!result) return;
    log.mutate(
      {
        data: {
          resultId: result.id,
          informedTo: v.informedTo,
          role: v.role,
          phone: v.phone || null,
          readBack: true,
          note: v.note || null,
        },
      },
      {
        onSuccess: () => {
          toast.success(t('lab.critical.logged'));
          void invalidateLab(queryClient);
          onOpenChange(false);
        },
        onError: (e) => toast.error(labErrorText(t, e)),
      },
    );
  });
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('lab.critical.title')}
      description={
        result
          ? t('lab.critical.description', {
              test: result.test,
              value: `${result.display} ${result.unit ?? ''}`.trim(),
              minutes: minutesSince(result.enteredAt),
            })
          : undefined
      }
      submitLabel={t('lab.critical.save')}
      pending={log.isPending}
      onSubmit={() => void submit()}
    >
      {(calls.data?.length ?? 0) > 0 && (
        <ul className="space-y-1 rounded-md border p-2 text-sm" aria-label={t('lab.critical.earlier')}>
          {calls.data!.map((c) => (
            <li key={c.id}>
              {t('lab.critical.callLine', {
                to: c.informedTo,
                role: c.role,
                at: formatDateTime(c.informedAt),
                by: c.informedBy.name,
                minutes: c.minutes,
              })}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-to`} label={t('lab.critical.informedTo')} error={errors.informedTo}>
          <Input id={`${id}-to`} className="h-11" autoFocus {...form.register('informedTo')} />
        </FormField>
        <FormField id={`${id}-role`} label={t('lab.critical.role')} error={errors.role}>
          <Input id={`${id}-role`} className="h-11" {...form.register('role')} />
        </FormField>
        <FormField id={`${id}-phone`} label={t('lab.critical.phone')} error={errors.phone}>
          <Input id={`${id}-phone`} className="h-11" inputMode="tel" {...form.register('phone')} />
        </FormField>
        <FormField id={`${id}-note`} label={t('lab.critical.note')} error={errors.note}>
          <Input id={`${id}-note`} className="h-11" {...form.register('note')} />
        </FormField>
      </div>
      <Field data-invalid={!!errors.readBack} orientation="horizontal">
        <Checkbox
          id={`${id}-rb`}
          className="size-5"
          checked={readBack}
          onCheckedChange={(v) => form.setValue('readBack', v === true, { shouldValidate: true })}
        />
        <FieldLabel htmlFor={`${id}-rb`}>{t('lab.critical.readBack')}</FieldLabel>
      </Field>
      {errors.readBack && <FieldError>{t('lab.critical.readBackRequired')}</FieldError>}
    </FormDialog>
  );
}

/**
 * Tube labels to print at the counter or bedside (spec W1 / W2): each with the Code 128 barcode of the sample no.
 * (the lab scans it), the patient's two identifiers, the tests and the tube. 50 × 25 mm cells on an A4 sheet.
 */
export function TubeLabels({ order, samples }: { order: LabOrder; samples: readonly LabSample[] }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-3 gap-2 text-[10px] leading-tight text-black">
      {samples.map((s) => (
        <div key={s.id} className="space-y-0.5 border border-black p-1.5" style={{ minHeight: '25mm' }}>
          <p className="truncate font-bold">{order.patient.fullName}</p>
          <p className="font-mono">
            {order.patient.uhid} · {order.patient.ageYears ?? '-'}/{order.patient.gender}
          </p>
          <Barcode value={s.sampleNo} height={28} width={1.1} />
          <p className="font-mono font-semibold">{s.sampleNo}</p>
          <p className="truncate">
            {t(`lab.container.${s.container}`)} · {s.tests.join(', ')}
          </p>
          {order.priority !== 'ROUTINE' && <p className="font-bold">{t(`lab.priority.${order.priority}`)}</p>}
        </div>
      ))}
    </div>
  );
}

/**
 * Critical results still waiting for the call to the doctor (BR-08). Shown to those who log calls or authorise;
 * rows past the escalation time are marked.
 */
export function CriticalBanner() {
  const { t } = useTranslation();
  const canLog = usePermission('lab.critical.log');
  const canSee = usePermission('lab.result.authorise') || canLog;
  const pending = useLabCriticalPending({ query: { enabled: canSee, refetchInterval: 30_000 } });
  const [calling, setCalling] = useState<LabCriticalPending | null>(null);
  if (!canSee || !pending.data?.length) return null;
  return (
    <section
      aria-label={t('lab.critical.pending')}
      className="space-y-2 rounded-lg border-2 border-red-500 bg-red-50 p-3 text-red-950"
    >
      <h2 className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="size-5" aria-hidden />
        {t('lab.critical.pendingCount', { count: pending.data.length })}
      </h2>
      <ul className="space-y-2">
        {pending.data.map((c) => (
          <li
            key={c.resultId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white p-2"
          >
            <span className="text-sm">
              <span className="font-semibold">
                {c.test.name}: {c.display} {c.unit ?? ''}
              </span>{' '}
              <FlagBadge flag={c.flag} /> · {c.patient.fullName} ({c.patient.uhid})
              {c.bed ? ` · ${c.bed.wardName} ${c.bed.code}` : ''} · {c.doctor?.name ?? '-'} ·{' '}
              <span className={c.escalate ? 'font-bold text-red-700' : undefined}>
                {t('lab.critical.minutesAgo', { minutes: c.minutes })}
                {c.escalate && ` · ${t('lab.critical.escalate')}`}
              </span>
            </span>
            {canLog && (
              <Button className="min-h-11" variant="destructive" onClick={() => setCalling(c)}>
                <Phone aria-hidden />
                {t('lab.critical.log')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <CriticalCallDialog
        open={!!calling}
        onOpenChange={(v) => !v && setCalling(null)}
        result={
          calling && {
            id: calling.resultId,
            test: calling.test.name,
            display: calling.display,
            unit: calling.unit,
            enteredAt: calling.detectedAt,
          }
        }
      />
    </section>
  );
}
