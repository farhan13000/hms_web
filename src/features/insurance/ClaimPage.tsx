import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Banknote, FolderOpen, Plus, Send, Trash2, Undo2, XCircle } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { getBillingInvoicePdf } from '@/api/generated/billing/billing';
import {
  useClaimAction,
  useClaimPack,
  useGetClaim,
  useListInsurancePayers,
  useRecordSettlement,
  useRecoverClaim,
  useWriteOffClaim,
} from '@/api/generated/insurance/insurance';
import type { InsuranceClaim, InsuranceClaimActionAction } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { PrintPdfButton } from '@/features/billing/PrintButtons';
import { newKey } from '@/features/ip-billing/utils';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { applyApiError } from '@/lib/form-errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { Timeline } from './CasePage';
import { InsuranceNav } from './InsuranceNav';
import { netOf, SettlementSchema, type SettlementValues } from './schemas';
import {
  canCloseShortfall,
  canSettle,
  CLAIM_TONE,
  claimActions,
  docLabel,
  insuranceErrorText,
  invalidateInsurance,
  tdsOn,
} from './utils';

/**
 * /billing/insurance/claims/:id: one claim (spec F6 / F10 / F11): what the payer should pay, the claim pack to send,
 * the payer's answers, remittances (UTR, TDS, deductions) and what happens to a shortfall.
 */
export function ClaimPage() {
  const { id = '' } = useParams();
  const q = useGetClaim(id);
  if (q.isPending) return <Skeleton className="h-96 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <Claim claim={q.data} />;
}

type Dialog = InsuranceClaimActionAction | 'settle' | 'writeOff' | 'recover' | null;

function Claim({ claim }: { claim: InsuranceClaim }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Dialog>(null);
  const writeOff = useWriteOffClaim();
  const recover = useRecoverClaim();
  const close = () => setOpen(null);
  const shortfall = (mutate: typeof writeOff.mutateAsync, done: string) => (reason: string) =>
    mutate({ id: claim.id, data: { reason } }).then(
      () => {
        toast.success(done);
        close();
        void invalidateInsurance(queryClient);
      },
      (err: unknown) => toast.error(insuranceErrorText(t, err)),
    );
  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{claim.claimNo}</span>
            <StatusBadge tone={CLAIM_TONE[claim.status]}>
              {t(`insurance.claimStatus.${claim.status}`)}
            </StatusBadge>
            {claim.overdue && <StatusBadge tone="danger">{t('insurance.claims.late')}</StatusBadge>}
          </span>
        }
        description={
          <>
            {claim.patient?.fullName ?? t('ipBilling.unknownPatient')}
            {claim.patient && ` · ${claim.patient.uhid}`} · {claim.payer.name}
            {claim.payerRef && ` · ${t('insurance.preauth.payerRef')} ${claim.payerRef}`} ·{' '}
            {claim.submittedAt
              ? t('insurance.claims.sentOn', { date: formatDate(claim.submittedAt) })
              : t('insurance.claims.sendBy', { date: formatDate(claim.dueBy) })}
          </>
        }
        actions={
          <Button asChild variant="outline" className="min-h-11">
            <Link to={`/billing/insurance/cases/${claim.accountId}`}>
              <FolderOpen aria-hidden />
              {t('insurance.claim.openCase')}
            </Link>
          </Button>
        }
      />
      <InsuranceNav />

      <dl className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label={t('insurance.claim.money')}>
        <Amount label={t('insurance.claim.expected')} paise={claim.expected} strong />
        {claim.absorbed > 0 && <Amount label={t('insurance.claim.absorbed')} paise={claim.absorbed} />}
        <Amount label={t('insurance.claim.settled')} paise={claim.settled} />
        <Amount label={t('insurance.claim.tds')} paise={claim.tds} />
        {claim.writtenOff > 0 && <Amount label={t('insurance.claim.writtenOff')} paise={claim.writtenOff} />}
        {claim.recovered > 0 && <Amount label={t('insurance.claim.recovered')} paise={claim.recovered} />}
        <Amount
          label={t('insurance.claim.outstanding')}
          paise={claim.outstanding}
          strong
          testId="outstanding"
        />
      </dl>

      <div className="flex flex-wrap gap-2">
        {has('insurance.claim.manage') &&
          claimActions(claim.status).map((a) => (
            <Button
              key={a}
              variant={a === 'submit' || a === 'reply' ? 'default' : 'outline'}
              className="min-h-11"
              onClick={() => setOpen(a)}
            >
              {a === 'submit' && <Send aria-hidden />}
              {a === 'reject' && <XCircle aria-hidden />}
              {t(`insurance.claim.action.${a}`)}
            </Button>
          ))}
        {has('insurance.settle') && canSettle(claim.status) && (
          <Button className="min-h-11" onClick={() => setOpen('settle')}>
            <Banknote aria-hidden />
            {t('insurance.settle.open')}
          </Button>
        )}
        {canCloseShortfall(claim.status) && claim.outstanding > 0 && (
          <>
            {has('insurance.writeoff') && (
              <Button variant="outline" className="min-h-11" onClick={() => setOpen('writeOff')}>
                <Trash2 aria-hidden />
                {t('insurance.claim.writeOff')}
              </Button>
            )}
            {has('insurance.settle') && (
              <Button variant="outline" className="min-h-11" onClick={() => setOpen('recover')}>
                <Undo2 aria-hidden />
                {t('insurance.claim.recover')}
              </Button>
            )}
          </>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Pack claim={claim} />
        <section className="rounded-lg border p-4" aria-labelledby="history-title">
          <h2 id="history-title" className="mb-3 font-semibold">
            {t('insurance.claim.history')}
          </h2>
          <Timeline events={claim.events} statusKey="claimStatus" />
        </section>
        <Settlements claim={claim} />
      </div>

      {open && open !== 'settle' && open !== 'writeOff' && open !== 'recover' && (
        <ClaimActionDialog claim={claim} action={open} onClose={close} />
      )}
      {open === 'settle' && <SettlementDialog claim={claim} onClose={close} />}
      <ReasonDialog
        open={open === 'writeOff'}
        onOpenChange={(o) => !o && close()}
        title={t('insurance.claim.writeOff')}
        description={t('insurance.claim.writeOffText', { amount: `₹${paiseToInput(claim.outstanding)}` })}
        confirmLabel={t('insurance.claim.writeOff')}
        minLength={3}
        pending={writeOff.isPending}
        onConfirm={(reason) =>
          void shortfall(writeOff.mutateAsync, t('insurance.claim.writtenOffDone'))(reason)
        }
      />
      <ReasonDialog
        open={open === 'recover'}
        onOpenChange={(o) => !o && close()}
        title={t('insurance.claim.recover')}
        description={t('insurance.claim.recoverText', { amount: `₹${paiseToInput(claim.outstanding)}` })}
        confirmLabel={t('insurance.claim.recover')}
        minLength={3}
        pending={recover.isPending}
        onConfirm={(reason) =>
          void shortfall(recover.mutateAsync, t('insurance.claim.recoveredDone'))(reason)
        }
      />
    </div>
  );
}

function Amount({
  label,
  paise,
  strong,
  testId,
}: {
  label: string;
  paise: number;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div className="rounded-lg border p-3" data-testid={testId}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={strong ? 'text-lg font-semibold' : 'text-lg'}>
        <Money paise={paise} />
      </dd>
    </div>
  );
}

/** The claim pack (spec F6): the final bill PDF, every uploaded document, and what the payer asks for but is missing. */
function Pack({ claim }: { claim: InsuranceClaim }) {
  const { t } = useTranslation();
  const q = useClaimPack(claim.id);
  return (
    <section className="rounded-lg border p-4" aria-labelledby="pack-title">
      <h2 id="pack-title" className="mb-3 font-semibold">
        {t('insurance.pack.title')}
      </h2>
      {q.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <ul className="divide-y">
            {q.data.items.map((item, i) => (
              <li key={`${item.kind}-${i}`} className="flex flex-wrap items-center gap-2 py-1">
                {item.kind === 'FINAL_BILL' ? (
                  <PrintPdfButton
                    load={() => getBillingInvoicePdf(claim.invoiceId)}
                    title={claim.invoiceNo ?? claim.claimNo}
                    label={t('insurance.pack.finalBill')}
                  />
                ) : item.present && item.url ? (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-11 content-center underline"
                  >
                    {docLabel(t, item.kind)}
                  </a>
                ) : (
                  <span className="min-h-11 content-center text-amber-800">
                    ○ {docLabel(t, item.kind)} · {t('insurance.pack.missing')}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {q.data.missingDocs.length > 0 ? (
            <p className="mt-2 text-sm text-amber-800">
              {t('insurance.pack.uploadFirst')}{' '}
              <Link className="underline" to={`/billing/insurance/cases/${claim.accountId}`}>
                {t('insurance.claim.openCase')}
              </Link>
            </p>
          ) : (
            <p className="mt-2 text-sm text-emerald-700">{t('insurance.pack.complete')}</p>
          )}
        </>
      )}
    </section>
  );
}

function Settlements({ claim }: { claim: InsuranceClaim }) {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border p-4 lg:col-span-2" aria-labelledby="settlements-title">
      <h2 id="settlements-title" className="mb-3 font-semibold">
        {t('insurance.settle.title')}
      </h2>
      {claim.settlements.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('insurance.settle.none')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">{t('insurance.settle.paidOn')}</th>
                <th className="py-1 pr-3 font-medium">{t('insurance.settle.utr')}</th>
                <th className="py-1 pr-3 text-right font-medium">{t('insurance.settle.gross')}</th>
                <th className="py-1 pr-3 text-right font-medium">{t('insurance.settle.tds')}</th>
                <th className="py-1 pr-3 text-right font-medium">{t('insurance.settle.net')}</th>
                <th className="py-1 font-medium">{t('insurance.settle.deductions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {claim.settlements.map((s) => (
                <tr key={s.id}>
                  <td className="py-1 pr-3">{formatDate(s.paidOn)}</td>
                  <td className="py-1 pr-3 font-mono">{s.utr}</td>
                  <td className="py-1 pr-3 text-right">
                    <Money paise={s.gross} />
                  </td>
                  <td className="py-1 pr-3 text-right">
                    <Money paise={s.tds} />
                  </td>
                  <td className="py-1 pr-3 text-right">
                    <Money paise={s.net} />
                  </td>
                  <td className="py-1">
                    {s.deductions.map((d, i) => (
                      <span key={i} className="block">
                        {d.reason}: <Money paise={d.amount} />
                      </span>
                    ))}
                    <span className="block text-xs text-muted-foreground">
                      {s.createdBy.name} · {formatDateTime(s.createdAt)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const ActionSchema = (needsNote: boolean) =>
  z.object({
    payerRef: z.string().trim().max(60),
    note: needsNote
      ? z.string().trim().min(3, 'ipBilling.errors.reasonMin').max(500)
      : z.string().trim().max(500),
  });
type ActionValues = { payerRef: string; note: string };

/** submit / query / reply / reject / appeal: the payer's answers and the desk's replies, each with a note. */
function ClaimActionDialog({
  claim,
  action,
  onClose,
}: {
  claim: InsuranceClaim;
  action: InsuranceClaimActionAction;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const act = useClaimAction();
  const needsNote = action !== 'submit';
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ActionValues>({
    resolver: zodResolver(ActionSchema(needsNote)),
    defaultValues: { payerRef: claim.payerRef ?? '', note: '' },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await act.mutateAsync({
        id: claim.id,
        data: { action, payerRef: v.payerRef || null, note: v.note || null },
      });
      toast.success(t('insurance.claim.moved', { status: t(`insurance.claim.action.${action}`) }));
      void invalidateInsurance(queryClient);
      onClose();
    } catch (error) {
      setFormError(insuranceErrorText(t, error));
    }
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t(`insurance.claim.action.${action}`)}
      description={t(`insurance.claim.actionHint.${action}`)}
      submitLabel={t(`insurance.claim.action.${action}`)}
      pending={act.isPending}
      onSubmit={() => void submit()}
    >
      <FormField
        id={`${id}-ref`}
        label={t('insurance.claim.payerRef')}
        hint={t('insurance.preauth.payerRefHint')}
      >
        <Input id={`${id}-ref`} className="h-11" autoFocus={!needsNote} {...form.register('payerRef')} />
      </FormField>
      <FormField
        id={`${id}-note`}
        label={needsNote ? t('insurance.reason') : t('insurance.note')}
        error={errors.note}
      >
        <Textarea id={`${id}-note`} rows={3} autoFocus={needsNote} {...form.register('note')} />
      </FormField>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

/** Today in India (YYYY-MM-DD), the default "paid on". */
const todayIST = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** A remittance from the payer (spec F10): UTR, date, gross, TDS, the payer's deductions, and "final". */
export function SettlementDialog({ claim, onClose }: { claim: InsuranceClaim; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const record = useRecordSettlement();
  const payers = useListInsurancePayers({ includeInactive: 'true' });
  const tdsBp = payers.data?.find((p) => p.id === claim.payer.id)?.tdsBp ?? 0;
  const [key] = useState(newKey);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SettlementValues>({
    resolver: zodResolver(SettlementSchema),
    defaultValues: {
      utr: '',
      paidOn: todayIST(),
      gross: paiseToInput(claim.outstanding),
      tds: paiseToInput(tdsOn(claim.outstanding, tdsBp)),
      deductions: [],
      final: true,
    },
  });
  const { errors } = form.formState;
  // the payer list may arrive after the form opens: fill its usual TDS then, unless the desk already typed one
  useEffect(() => {
    if (tdsBp > 0 && !form.getFieldState('tds').isDirty) {
      form.setValue('tds', paiseToInput(tdsOn(parseRupees(form.getValues('gross')) ?? 0, tdsBp)));
    }
  }, [tdsBp, form]);
  const deductions = useFieldArray({ control: form.control, name: 'deductions' });
  const watched = useWatch({ control: form.control, name: ['gross', 'tds'] });
  const net = netOf({ gross: watched[0], tds: watched[1] });
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    const gross = parseRupees(v.gross)!;
    const tds = parseRupees(v.tds || '0')!;
    try {
      await record.mutateAsync({
        id: claim.id,
        headers: { 'Idempotency-Key': key },
        data: {
          utr: v.utr.trim(),
          paidOn: v.paidOn,
          gross,
          tds,
          net: gross - tds,
          deductions: v.deductions.map((d) => ({ reason: d.reason.trim(), amount: parseRupees(d.amount)! })),
          final: v.final,
        },
      });
      toast.success(t('insurance.settle.saved'));
      void invalidateInsurance(queryClient);
      onClose();
    } catch (error) {
      if (problemOf(error)?.code === 'SETTLEMENT_MISMATCH') {
        setFormError(insuranceErrorText(t, error));
        return;
      }
      setFormError(
        applyApiError(form, error, {
          codes: {
            SETTLEMENT_EXCEEDS_CLAIM: ['gross', 'insurance.errors.SETTLEMENT_EXCEEDS_CLAIM'],
            DUPLICATE_UTR: ['utr', 'insurance.errors.DUPLICATE_UTR'],
          },
          fields: { utr: true, paidOn: true, gross: true, tds: true },
        }),
      );
    }
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={t('insurance.settle.open')}
      description={t('insurance.settle.description', { amount: `₹${paiseToInput(claim.outstanding)}` })}
      submitLabel={t('insurance.settle.save')}
      pending={record.isPending}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-utr`} label={t('insurance.settle.utr')} error={errors.utr}>
          <Input id={`${id}-utr`} className="h-11" autoFocus {...form.register('utr')} />
        </FormField>
        <FormField id={`${id}-date`} label={t('insurance.settle.paidOn')} error={errors.paidOn}>
          <Input id={`${id}-date`} type="date" className="h-11" {...form.register('paidOn')} />
        </FormField>
        <FormField id={`${id}-gross`} label={t('insurance.settle.gross')} error={errors.gross}>
          <RupeeInput id={`${id}-gross`} {...form.register('gross')} />
        </FormField>
        <FormField id={`${id}-tds`} label={t('insurance.settle.tds')} error={errors.tds}>
          <RupeeInput id={`${id}-tds`} {...form.register('tds')} />
        </FormField>
      </div>
      <p className="text-sm" data-testid="settlement-net">
        {t('insurance.settle.netIs')} {net === null ? '—' : <Money paise={net} className="font-semibold" />}
      </p>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('insurance.settle.deductions')}</legend>
        {deductions.fields.map((f, i) => (
          <div key={f.id} className="flex flex-wrap items-end gap-2">
            <FormField
              id={`${id}-dr-${i}`}
              label={t('insurance.settle.deductionReason')}
              error={errors.deductions?.[i]?.reason}
            >
              <Input id={`${id}-dr-${i}`} className="h-11" {...form.register(`deductions.${i}.reason`)} />
            </FormField>
            <FormField
              id={`${id}-da-${i}`}
              label={t('insurance.settle.deductionAmount')}
              error={errors.deductions?.[i]?.amount}
            >
              <RupeeInput id={`${id}-da-${i}`} {...form.register(`deductions.${i}.amount`)} />
            </FormField>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              aria-label={t('insurance.settle.removeDeduction')}
              onClick={() => deductions.remove(i)}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => deductions.append({ reason: '', amount: '' })}
        >
          <Plus aria-hidden />
          {t('insurance.settle.addDeduction')}
        </Button>
      </fieldset>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-5" {...form.register('final')} />
        {t('insurance.settle.final')}
      </label>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}
