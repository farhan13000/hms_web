import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  CalendarClock,
  DoorOpen,
  HeartPulse,
  LogOut,
  ReceiptIndianRupee,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  adviseIpdDischarge,
  cancelIpdAdmission,
  cancelIpdDischargeAdvice,
  changeIpdDoctor,
  clearIpdDischargeItem,
  endIpdTempAbsence,
  startIpdTempAbsence,
  updateIpdAdmission,
  useGetIpdAdmission,
  useListIpdWards,
} from '@/api/generated/ipd/ipd';
import type { IpdAdmissionDetail, IpdChecklistItem } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge, type StatusTone } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { DoctorPicker } from '@/features/opd/DoctorPicker';
import { formatDate, formatDateTime } from '@/lib/format';
import { DischargeDialog } from './DischargeDialog';
import { IpdTabs } from './IpdTabs';
import { DocumentsCard, PassesCard } from './PassesCard';
import { TransferActions, TransferRequestDialog, TransferRow } from './TransferDialogs';
import { ADMISSION_TONE, invalidateIpd, ipdErrorText } from './utils';

type Open = 'edd' | 'doctor' | 'transfer' | 'away' | 'advise' | 'unadvise' | 'discharge' | 'cancel' | null;

/** One admission (W5–W8): who, where, the bed history, transfers, passes, papers and the discharge checklist. */
export function AdmissionPage() {
  const { id = '' } = useParams();
  const query = useGetIpdAdmission(id);
  return (
    <>
      <IpdTabs />
      {query.isPending ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <AdmissionView a={query.data} key={query.data.id} />
      )}
    </>
  );
}

function AdmissionView({ a }: { a: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const can = usePermissions();
  const wards = useListIpdWards({ includeInactive: 'false' });
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const live = a.status === 'ADMITTED' || a.status === 'DISCHARGE_ADVISED';
  const away = a.bedStatus === 'TEMP_ABSENT';
  const activeTransfer = a.transfers.find((x) => x.status === 'REQUESTED' || x.status === 'ACCEPTED');
  const pending = a.checklist.filter((c) => c.mandatory && c.status === 'PENDING').length;

  /** Run one action, toast the result, refresh every IPD query; errors stay readable. */
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setOpen(null);
      await invalidateIpd(queryClient);
    } catch (err) {
      toast.error(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const close = (o: boolean) => !o && setOpen(null);

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {a.patient.fullName}
            <StatusBadge tone={ADMISSION_TONE[a.status] ?? 'neutral'}>
              {t(`ipd.admissionStatus.${a.status}`)}
            </StatusBadge>
            {away && <StatusBadge tone="warning">{t('ipd.status.TEMP_ABSENT')}</StatusBadge>}
            {a.mlc && <StatusBadge tone="danger">{t('ipd.mlc')}</StatusBadge>}
          </span>
        }
        description={
          <>
            <span className="font-mono font-semibold" data-testid="ipno">
              {a.ipNo}
            </span>{' '}
            · {a.patient.uhid} ·{' '}
            {[
              a.patient.gender,
              a.patient.ageYears != null ? t('ipd.years', { count: a.patient.ageYears }) : null,
            ]
              .filter(Boolean)
              .join(' / ')}
          </>
        }
        actions={
          live && (
            <>
              {can('billing.ip.view') && (
                <Button asChild variant="outline" className="min-h-11">
                  <Link to={`/billing/ip/${a.id}`}>
                    <ReceiptIndianRupee aria-hidden />
                    {t('ipd.adm.openBilling')}
                  </Link>
                </Button>
              )}
              {can('insurance.view') && (
                <Button asChild variant="outline" className="min-h-11">
                  <Link to={`/billing/insurance/admissions/${a.id}`}>
                    <ShieldCheck aria-hidden />
                    {t('ipd.adm.openInsurance')}
                  </Link>
                </Button>
              )}
              {can('nursing.view') && (
                <Button asChild variant="outline" className="min-h-11">
                  <Link to={`/ward/${a.id}`}>
                    <HeartPulse aria-hidden />
                    {t('ipd.adm.openChart')}
                  </Link>
                </Button>
              )}
              {can('ipd.edd.update') && (
                <Button variant="outline" className="min-h-11" onClick={() => setOpen('edd')}>
                  <CalendarClock aria-hidden />
                  {t('ipd.adm.edd')}
                </Button>
              )}
              {can('ipd.transfer') && (
                <>
                  <Button variant="outline" className="min-h-11" onClick={() => setOpen('doctor')}>
                    <Stethoscope aria-hidden />
                    {t('ipd.adm.changeDoctor')}
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!!activeTransfer || away}
                    onClick={() => setOpen('transfer')}
                  >
                    <ArrowLeftRight aria-hidden />
                    {t('ipd.adm.transfer')}
                  </Button>
                  {away ? (
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={busy}
                      onClick={() => void run(() => endIpdTempAbsence(a.id), t('ipd.adm.returned'))}
                    >
                      <UserRound aria-hidden />
                      {t('ipd.adm.return')}
                    </Button>
                  ) : (
                    <Button variant="outline" className="min-h-11" onClick={() => setOpen('away')}>
                      <DoorOpen aria-hidden />
                      {t('ipd.adm.away')}
                    </Button>
                  )}
                </>
              )}
              {a.status === 'ADMITTED' && can('ipd.discharge.advise') && (
                <Button className="min-h-11" onClick={() => setOpen('advise')}>
                  {t('ipd.adm.advise')}
                </Button>
              )}
              {a.status === 'DISCHARGE_ADVISED' && can('ipd.discharge.advise') && (
                <Button variant="outline" className="min-h-11" onClick={() => setOpen('unadvise')}>
                  {t('ipd.adm.cancelAdvice')}
                </Button>
              )}
              {can('ipd.discharge') && (
                <Button
                  className="min-h-11"
                  onClick={() => setOpen('discharge')}
                  data-testid="discharge-open"
                >
                  <LogOut aria-hidden />
                  {t('ipd.adm.discharge')}
                </Button>
              )}
              {a.status === 'ADMITTED' && can('ipd.admit') && (
                <Button variant="ghost" className="min-h-11" onClick={() => setOpen('cancel')}>
                  {t('ipd.adm.cancel')}
                </Button>
              )}
            </>
          )
        }
      />

      <section className="grid gap-x-6 gap-y-2 rounded-lg border p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Info label={t('ipd.adm.bed')}>{a.bed ? `${a.bed.ward.name} · ${a.bed.code}` : '—'}</Info>
        <Info label={t('ipd.adm.doctor')}>
          {a.doctor.name} · {a.department.name}
        </Info>
        <Info label={t('ipd.adm.admittedAt')}>{formatDateTime(a.admittedAt)}</Info>
        <Info label={t('ipd.adm.eddLabel')}>
          {a.expectedDischargeDate ? formatDate(a.expectedDischargeDate) : '—'}
        </Info>
        <Info label={t('ipd.adm.payer')}>
          {t(`ipd.payer.${a.payer}`)}
          {a.preauthRef ? ` · ${a.preauthRef}` : ''}
        </Info>
        <Info label={t('ipd.adm.estimate')}>{a.estimate != null ? <Money paise={a.estimate} /> : '—'}</Info>
        <Info label={t('ipd.adm.deposit')}>{a.deposit != null ? <Money paise={a.deposit} /> : '—'}</Info>
        <Info label={t('ipd.adm.admittedBy')}>{a.admittedBy.name}</Info>
        <div className="sm:col-span-2 lg:col-span-4">
          <Info label={t('ipd.adm.diagnosis')}>{a.provisionalDiagnosis}</Info>
        </div>
        {a.genderOverrideReason && (
          <div className="sm:col-span-2 lg:col-span-4">
            <Info label={t('ipd.adm.genderOverride')}>{a.genderOverrideReason}</Info>
          </div>
        )}
        {a.dischargedAt && (
          <Info label={t('ipd.adm.dischargedAt')}>
            {formatDateTime(a.dischargedAt)}
            {a.dischargeType ? ` · ${t(`ipd.dischargeType.${a.dischargeType}`)}` : ''}
          </Info>
        )}
        {a.cancelReason && <Info label={t('ipd.adm.cancelReason')}>{a.cancelReason}</Info>}
      </section>

      {a.checklist.length > 0 && (
        <Checklist
          a={a}
          pending={pending}
          canClear={can('ipd.discharge.clear') && a.status === 'DISCHARGE_ADVISED'}
          onClear={(item, status) =>
            void run(
              () => clearIpdDischargeItem(a.id, item.item, { status }),
              t('ipd.checklist.cleared', { item: t(`ipd.checklist.${item.item}`) }),
            )
          }
          busy={busy}
        />
      )}

      <section className="rounded-lg border p-4" aria-labelledby="timeline-title">
        <h2 id="timeline-title" className="mb-3 font-semibold">
          {t('ipd.adm.timeline')}
        </h2>
        <ol className="space-y-2 text-sm">
          {a.bedTimeline.map((b) => (
            <li key={`${b.bedId}-${b.fromAt}`} className="flex flex-wrap gap-x-3">
              <span className="font-medium">
                {b.ward.name} · {b.bedCode}
              </span>
              <span className="text-muted-foreground">{t(`ipd.category.${b.category}`)}</span>
              <span>{t(`ipd.moveReason.${b.reason}`)}</span>
              <span className="text-muted-foreground">
                {formatDateTime(b.fromAt)} → {b.toAt ? formatDateTime(b.toAt) : t('ipd.adm.now')}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-lg border p-4" aria-labelledby="transfers-title">
        <h2 id="transfers-title" className="mb-3 font-semibold">
          {t('ipd.transfer.title')}
        </h2>
        {a.transfers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('ipd.transfer.none')}</p>
        ) : (
          <ul className="divide-y">
            {a.transfers.map((tr) => (
              <li key={tr.id} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <TransferRow transfer={tr} />
                </div>
                <TransferActions
                  transfer={tr}
                  acceptanceRequired={
                    wards.data?.items.find((w) => w.id === tr.toWard.id)?.acceptanceRequired
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <PassesCard admission={a} />
        <DocumentsCard admission={a} />
      </div>

      <EddDialog
        a={a}
        open={open === 'edd'}
        onOpenChange={close}
        busy={busy}
        onSave={(edd) =>
          void run(
            () => updateIpdAdmission(a.id, { expectedDischargeDate: edd || null }),
            t('ipd.adm.eddSaved'),
          )
        }
      />
      <DoctorDialog
        a={a}
        open={open === 'doctor'}
        onOpenChange={close}
        busy={busy}
        onSave={(doctorId, reason) =>
          void run(() => changeIpdDoctor(a.id, { doctorId, reason }), t('ipd.adm.doctorChanged'))
        }
      />
      {open === 'transfer' && (
        <TransferRequestDialog admissionId={a.id} currentBedId={a.bed?.id} open onOpenChange={close} />
      )}
      <ReasonDialog
        open={open === 'away'}
        onOpenChange={close}
        title={t('ipd.adm.awayTitle')}
        description={t('ipd.adm.awayText')}
        confirmLabel={t('ipd.adm.away')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void run(() => startIpdTempAbsence(a.id, { reason }), t('ipd.adm.awayDone'))}
      />
      <AdviseDialog
        open={open === 'advise'}
        onOpenChange={close}
        busy={busy}
        onSave={(plannedAt) =>
          void run(
            () => adviseIpdDischarge(a.id, plannedAt ? { plannedAt: new Date(plannedAt).toISOString() } : {}),
            t('ipd.adm.advised'),
          )
        }
      />
      <ReasonDialog
        open={open === 'unadvise'}
        onOpenChange={close}
        title={t('ipd.adm.cancelAdvice')}
        description={t('ipd.adm.cancelAdviceText')}
        confirmLabel={t('ipd.adm.cancelAdvice')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) =>
          void run(() => cancelIpdDischargeAdvice(a.id, { reason }), t('ipd.adm.adviceCancelled'))
        }
      />
      <ReasonDialog
        open={open === 'cancel'}
        onOpenChange={close}
        title={t('ipd.adm.cancelTitle', { ipNo: a.ipNo })}
        description={t('ipd.adm.cancelText')}
        confirmLabel={t('ipd.adm.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void run(() => cancelIpdAdmission(a.id, { reason }), t('ipd.adm.cancelled'))}
      />
      {open === 'discharge' && <DischargeDialog admission={a} open onOpenChange={close} />}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{children}</p>
    </div>
  );
}

const CHECK_TONE: Record<string, StatusTone> = { PENDING: 'warning', DONE: 'success', NA: 'neutral' };

/** The discharge checklist (W7): each department marks its item done; optional items may be "not needed". */
function Checklist({
  a,
  pending,
  canClear,
  onClear,
  busy,
}: {
  a: IpdAdmissionDetail;
  pending: number;
  canClear: boolean;
  onClear: (item: IpdChecklistItem, status: 'DONE' | 'NA') => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border p-4" aria-labelledby="checklist-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="checklist-title" className="font-semibold">
          {t('ipd.checklist.title')}
        </h2>
        <p className="text-sm" data-testid="pending-count">
          {pending ? t('ipd.checklist.pending', { count: pending }) : t('ipd.checklist.allClear')}
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {a.checklist.map((c) => (
          <li key={c.item} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {t(`ipd.checklist.${c.item}`)}
                {!c.mandatory && (
                  <span className="text-xs text-muted-foreground"> · {t('ipd.checklist.optional')}</span>
                )}
              </p>
              {c.doneBy && (
                <p className="text-xs text-muted-foreground">
                  {c.doneBy.name} · {c.doneAt ? formatDateTime(c.doneAt) : ''}
                </p>
              )}
            </div>
            <StatusBadge tone={CHECK_TONE[c.status] ?? 'neutral'}>
              {t(`ipd.checkStatus.${c.status}`)}
            </StatusBadge>
            {canClear && c.status === 'PENDING' && (
              <>
                <Button size="sm" className="min-h-11" disabled={busy} onClick={() => onClear(c, 'DONE')}>
                  {t('ipd.checklist.done')}
                </Button>
                {!c.mandatory && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => onClear(c, 'NA')}
                  >
                    {t('ipd.checklist.na')}
                  </Button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EddDialog({
  a,
  open,
  onOpenChange,
  busy,
  onSave,
}: {
  a: IpdAdmissionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSave: (edd: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [edd, setEdd] = useState(a.expectedDischargeDate ?? '');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(edd);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('ipd.adm.edd')}</DialogTitle>
            <DialogDescription>{t('ipd.adm.eddText')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-edd`}>{t('ipd.adm.eddLabel')}</FieldLabel>
            <Input
              id={`${id}-edd`}
              type="date"
              className="h-11"
              value={edd}
              onChange={(e) => setEdd(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DoctorDialog({
  a,
  open,
  onOpenChange,
  busy,
  onSave,
}: {
  a: IpdAdmissionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSave: (doctorId: string, reason: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [departmentId, setDepartmentId] = useState(a.department.id);
  const [doctorId, setDoctorId] = useState('');
  const [reason, setReason] = useState('');
  const ready = !!doctorId && doctorId !== a.doctor.id && reason.trim().length >= 3;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) onSave(doctorId, reason.trim());
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('ipd.adm.changeDoctor')}</DialogTitle>
            <DialogDescription>{t('ipd.adm.changeDoctorText', { name: a.doctor.name })}</DialogDescription>
          </DialogHeader>
          <DoctorPicker
            departmentId={departmentId}
            doctorId={doctorId}
            onDepartment={(d) => {
              setDepartmentId(d);
              setDoctorId('');
            }}
            onDoctor={(d) => setDoctorId(d?.id ?? '')}
          />
          <Field>
            <FieldLabel htmlFor={`${id}-reason`}>{t('ipd.adm.reason')}</FieldLabel>
            <Textarea
              id={`${id}-reason`}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy || !ready}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AdviseDialog({
  open,
  onOpenChange,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSave: (plannedAt: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [plannedAt, setPlannedAt] = useState('');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(plannedAt);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('ipd.adm.advise')}</DialogTitle>
            <DialogDescription>{t('ipd.adm.adviseText')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-at`}>{t('ipd.adm.plannedAt')}</FieldLabel>
            <Input
              id={`${id}-at`}
              type="datetime-local"
              className="h-11"
              value={plannedAt}
              onChange={(e) => setPlannedAt(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('ipd.adm.advise')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
