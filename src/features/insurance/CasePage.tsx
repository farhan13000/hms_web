import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  FilePlus2,
  Pencil,
  ReceiptIndianRupee,
  Send,
  ShieldOff,
  Trash2,
  Upload,
} from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useGetBillingIpAccount,
  useGetBillingIpAccountByAdmission,
} from '@/api/generated/billing-ip/billing-ip';
import {
  uploadInsuranceDocument,
  useCreatePreauth,
  useGetAccountInsurance,
  useGetAccountSplit,
  useListInsurancePayers,
  usePreauthAction,
  useRemoveAccountPolicy,
  useSetAccountPolicy,
} from '@/api/generated/insurance/insurance';
import type {
  BillingIpAccount,
  InsuranceAccountInsurance,
  InsuranceAccountInsurancePolicy,
  InsuranceAccountSplit,
  InsurancePayer,
  InsurancePreauth,
  InsurancePreauthActionAction,
} from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermissions } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { ACCOUNT_TONE } from '@/features/ip-billing/utils';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { bpToPercentText, paiseToInput, parsePercentToBp, parseRupees } from '@/lib/rupees';
import { InsuranceNav } from './InsuranceNav';
import { AMOUNT_ASKED, AMOUNT_REQUIRED, NOTE_REQUIRED, preauthStepSchema } from './schemas';
import {
  CLAIM_TONE,
  DOC_MAX_BYTES,
  DOC_TYPES,
  docKinds,
  docLabel,
  insuranceErrorText,
  invalidateInsurance,
  PREAUTH_TONE,
  preauthActions,
} from './utils';

/**
 * /billing/insurance/cases/:accountId (also /billing/insurance/admissions/:admissionId): one insured stay: the policy
 * (spec W2 policy capture), the split of the running bill with the room-rent cap, the pre-auth with its documents and
 * history (W4), and the claims made from the final bill.
 */
export function CasePage() {
  const { admissionId, accountId } = useParams();
  const byAdmission = useGetBillingIpAccountByAdmission(admissionId ?? '', {
    query: { enabled: !!admissionId },
  });
  const byId = useGetBillingIpAccount(accountId ?? '', { query: { enabled: !!accountId } });
  const query = admissionId ? byAdmission : byId;
  if (query.isPending) return <Skeleton className="h-96 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <Case account={query.data} />;
}

function Case({ account }: { account: BillingIpAccount }) {
  const { t } = useTranslation();
  const ins = useGetAccountInsurance(account.id);
  const p = account.patient;
  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {p?.fullName ?? t('ipBilling.unknownPatient')}
            <StatusBadge tone={ACCOUNT_TONE[account.status]}>
              {t(`ipBilling.status.${account.status}`)}
            </StatusBadge>
          </span>
        }
        description={
          <>
            <span className="font-mono font-semibold">{account.admission.ipNo}</span>
            {p && ` · ${p.uhid}`}
            {account.admission.bed && ` · ${account.admission.bed.wardName} / ${account.admission.bed.code}`}
            {` · ${t('ipBilling.admitted', { date: formatDate(account.admission.admittedAt) })}`}
          </>
        }
        actions={
          <Button asChild variant="outline" className="min-h-11">
            <Link to={`/billing/ip/accounts/${account.id}`}>
              <ReceiptIndianRupee aria-hidden />
              {t('insurance.case.openAccount')}
            </Link>
          </Button>
        }
      />
      <InsuranceNav />
      {ins.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : ins.isError ? (
        <ErrorState error={ins.error} onRetry={() => void ins.refetch()} />
      ) : (
        <CaseBody account={account} data={ins.data} />
      )}
    </div>
  );
}

function CaseBody({ account, data }: { account: BillingIpAccount; data: InsuranceAccountInsurance }) {
  // the generated type says "never null" (open question 64); the API sends null for a stay without a policy
  const policy = data.policy as InsuranceAccountInsurancePolicy | null;
  const payers = useListInsurancePayers({ includeInactive: 'true' });
  const payer = payers.data?.find((x) => x.id === policy?.payer.id) ?? null;
  const live = data.preauths.find((x) => x.status !== 'REJECTED' && x.status !== 'CANCELLED') ?? null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <PolicyCard account={account} policy={policy} payers={payers.data ?? []} hasLive={!!live} />
      {policy ? <SplitCard accountId={account.id} /> : <div className="hidden lg:block" />}
      {policy && <PreauthCard account={account} preauths={data.preauths} live={live} />}
      {policy && <DocumentsCard account={account} data={data} payer={payer} live={live} />}
      <ClaimsCard data={data} />
    </div>
  );
}

// ---- the policy ------------------------------------------------------------------------------------------------

function PolicyCard({
  account,
  policy,
  payers,
  hasLive,
}: {
  account: BillingIpAccount;
  policy: InsuranceAccountInsurancePolicy | null;
  payers: InsurancePayer[];
  hasLive: boolean;
}) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const remove = useRemoveAccountPolicy();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const canEdit = has('insurance.preauth') && account.status === 'OPEN';
  return (
    <section className="rounded-lg border p-4" aria-labelledby="policy-title">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="policy-title" className="flex-1 font-semibold">
          {t('insurance.policy.title')}
        </h2>
        {canEdit && (
          <Button
            variant={policy ? 'outline' : 'default'}
            className="min-h-11"
            onClick={() => setEditing(true)}
          >
            {policy ? <Pencil aria-hidden /> : <FilePlus2 aria-hidden />}
            {policy ? t('insurance.policy.change') : t('insurance.policy.add')}
          </Button>
        )}
        {canEdit && policy && !hasLive && (
          <Button variant="outline" className="min-h-11" onClick={() => setRemoving(true)}>
            <Trash2 aria-hidden />
            {t('insurance.policy.remove')}
          </Button>
        )}
      </div>
      {!policy ? (
        <p className="text-sm text-muted-foreground">
          {account.corporate
            ? t('insurance.policy.companyPays', { name: account.corporate.name })
            : t('insurance.policy.none')}
        </p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t('insurance.policy.payer')}</dt>
          <dd>
            {policy.payer.name}{' '}
            <StatusBadge tone="info">{t(`insurance.payerType.${policy.payer.type}`)}</StatusBadge>
          </dd>
          {policy.tpa && (
            <>
              <dt className="text-muted-foreground">{t('insurance.policy.tpa')}</dt>
              <dd>{policy.tpa.name}</dd>
            </>
          )}
          <dt className="text-muted-foreground">{t('insurance.policy.policyNo')}</dt>
          <dd className="font-mono">
            {policy.policyNo}
            {policy.memberId && ` · ${policy.memberId}`}
          </dd>
          {(policy.validFrom || policy.validTo) && (
            <>
              <dt className="text-muted-foreground">{t('insurance.policy.valid')}</dt>
              <dd>
                {policy.validFrom ? formatDate(policy.validFrom) : '…'} –{' '}
                {policy.validTo ? formatDate(policy.validTo) : '…'}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">{t('insurance.policy.mode')}</dt>
          <dd>{policy.cashless ? t('insurance.policy.cashless') : t('insurance.policy.reimbursement')}</dd>
          <dt className="text-muted-foreground">{t('insurance.policy.sumInsured')}</dt>
          <dd>
            {policy.sumInsured !== null ? <Money paise={policy.sumInsured} /> : t('insurance.policy.noLimit')}
          </dd>
          <dt className="text-muted-foreground">{t('insurance.policy.roomCap')}</dt>
          <dd>
            {policy.roomRentCap !== null ? (
              <>
                <Money paise={policy.roomRentCap} /> {t('insurance.policy.perDay')}
                {policy.proportionate && ` · ${t('insurance.policy.proportionate')}`}
              </>
            ) : (
              t('insurance.policy.noCap')
            )}
          </dd>
          <dt className="text-muted-foreground">{t('insurance.policy.copay')}</dt>
          <dd>{bpToPercentText(policy.copayBp)} %</dd>
          {policy.exclusions.length > 0 && (
            <>
              <dt className="text-muted-foreground">{t('insurance.policy.exclusions')}</dt>
              <dd>{t('insurance.policy.exclusionsCount', { count: policy.exclusions.length })}</dd>
            </>
          )}
          {policy.eligibilityNotes && (
            <>
              <dt className="text-muted-foreground">{t('insurance.policy.notes')}</dt>
              <dd className="whitespace-pre-line">{policy.eligibilityNotes}</dd>
            </>
          )}
        </dl>
      )}
      {editing && (
        <PolicyDialog
          accountId={account.id}
          policy={policy}
          payers={payers}
          onClose={() => setEditing(false)}
        />
      )}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t('insurance.policy.removeTitle')}
        description={t('insurance.policy.removeText')}
        confirmLabel={t('insurance.policy.remove')}
        destructive
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutateAsync({ id: account.id }).then(
            () => {
              toast.success(t('insurance.policy.removed'));
              setRemoving(false);
              void invalidateInsurance(queryClient);
            },
            (err: unknown) => toast.error(insuranceErrorText(t, err)),
          )
        }
      />
    </section>
  );
}

const optionalRupees = z
  .string()
  .refine((v) => v.trim() === '' || (parseRupees(v) ?? 0) > 0, 'billing.pay.errors.amount');
const PolicySchema = z
  .object({
    payerId: z.string().min(1, 'insurance.policy.errors.payer'),
    tpaId: z.string(),
    policyNo: z.string().trim().min(2, 'insurance.policy.errors.policyNo').max(60),
    memberId: z.string().trim().max(60),
    holderName: z.string().trim().max(120),
    validFrom: z.string(),
    validTo: z.string(),
    sumInsured: optionalRupees,
    roomRentCap: optionalRupees,
    proportionate: z.boolean(),
    copay: z.string().refine((v) => parsePercentToBp(v) !== null, 'insurance.errors.percent'),
    cashless: z.boolean(),
    eligibilityNotes: z.string().trim().max(1000),
  })
  .refine((v) => !v.validFrom || !v.validTo || v.validFrom <= v.validTo, {
    path: ['validTo'],
    message: 'ipBilling.errors.INVALID_DATES',
  });
type PolicyValues = z.infer<typeof PolicySchema>;
const rupeesOrNull = (v: string) => (v.trim() === '' ? null : parseRupees(v));

function PolicyDialog({
  accountId,
  policy,
  payers,
  onClose,
}: {
  accountId: string;
  policy: InsuranceAccountInsurancePolicy | null;
  payers: InsurancePayer[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const save = useSetAccountPolicy();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PolicyValues>({
    resolver: zodResolver(PolicySchema),
    defaultValues: {
      payerId: policy?.payer.id ?? '',
      tpaId: policy?.tpa?.id ?? '',
      policyNo: policy?.policyNo ?? '',
      memberId: policy?.memberId ?? '',
      holderName: policy?.holderName ?? '',
      validFrom: policy?.validFrom ?? '',
      validTo: policy?.validTo ?? '',
      sumInsured: policy?.sumInsured ? paiseToInput(policy.sumInsured) : '',
      roomRentCap: policy?.roomRentCap ? paiseToInput(policy.roomRentCap) : '',
      proportionate: policy?.proportionate ?? true,
      copay: bpToPercentText(policy?.copayBp ?? 0),
      cashless: policy?.cashless ?? true,
      eligibilityNotes: policy?.eligibilityNotes ?? '',
    },
  });
  const { errors } = form.formState;
  const usable = (p: InsurancePayer) => p.isActive || p.id === policy?.payer.id || p.id === policy?.tpa?.id;
  const insurers = payers.filter((p) => p.type !== 'TPA' && usable(p));
  const tpas = payers.filter((p) => p.type === 'TPA' && usable(p));
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await save.mutateAsync({
        id: accountId,
        data: {
          payerId: v.payerId,
          tpaId: v.tpaId || null,
          policyNo: v.policyNo,
          memberId: v.memberId || null,
          holderName: v.holderName || null,
          validFrom: v.validFrom || null,
          validTo: v.validTo || null,
          sumInsured: rupeesOrNull(v.sumInsured),
          roomRentCap: rupeesOrNull(v.roomRentCap),
          proportionate: v.proportionate,
          copayBp: parsePercentToBp(v.copay)!,
          cashless: v.cashless,
          // exclusions have no screen yet: the ones on record are kept
          exclusions: policy?.exclusions ?? [],
          eligibilityNotes: v.eligibilityNotes || null,
        },
      });
      toast.success(t('insurance.policy.saved'));
      void invalidateInsurance(queryClient);
      onClose();
    } catch (error) {
      // a stay billed to a company, or a closed account: our words at the top of the form
      if (['PAYER_CONFLICT', 'ACCOUNT_NOT_OPEN'].includes(problemOf(error)?.code ?? '')) {
        setFormError(insuranceErrorText(t, error));
        return;
      }
      setFormError(
        applyApiError(form, error, {
          codes: {
            PAYER_NOT_FOUND: ['payerId', 'insurance.errors.PAYER_NOT_FOUND'],
            TPA_NOT_FOUND: ['tpaId', 'insurance.errors.TPA_NOT_FOUND'],
          },
          fields: { policyNo: true, memberId: true, validTo: true, sumInsured: true, roomRentCap: true },
        }),
      );
    }
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={policy ? t('insurance.policy.change') : t('insurance.policy.add')}
      submitLabel={t('common.save')}
      pending={save.isPending}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-payer`} label={t('insurance.policy.payer')} error={errors.payerId}>
          <NativeSelect
            id={`${id}-payer`}
            autoFocus
            aria-invalid={!!errors.payerId}
            emptyLabel={t('insurance.policy.pickPayer')}
            options={insurers.map((p) => [p.id, `${p.name} (${t(`insurance.payerType.${p.type}`)})`])}
            {...form.register('payerId')}
          />
        </FormField>
        <FormField id={`${id}-tpa`} label={t('insurance.policy.tpa')} error={errors.tpaId}>
          <NativeSelect
            id={`${id}-tpa`}
            emptyLabel={t('insurance.policy.noTpa')}
            options={tpas.map((p) => [p.id, p.name])}
            {...form.register('tpaId')}
          />
        </FormField>
        <FormField id={`${id}-no`} label={t('insurance.policy.policyNo')} error={errors.policyNo}>
          <Input id={`${id}-no`} className="h-11" {...form.register('policyNo')} />
        </FormField>
        <FormField id={`${id}-member`} label={t('insurance.policy.memberId')} error={errors.memberId}>
          <Input id={`${id}-member`} className="h-11" {...form.register('memberId')} />
        </FormField>
        <FormField id={`${id}-holder`} label={t('insurance.policy.holder')} error={errors.holderName}>
          <Input id={`${id}-holder`} className="h-11" {...form.register('holderName')} />
        </FormField>
        <div className="grid grid-cols-2 gap-2">
          <FormField id={`${id}-from`} label={t('insurance.policy.validFrom')}>
            <Input id={`${id}-from`} type="date" className="h-11" {...form.register('validFrom')} />
          </FormField>
          <FormField id={`${id}-to`} label={t('insurance.policy.validTo')} error={errors.validTo}>
            <Input id={`${id}-to`} type="date" className="h-11" {...form.register('validTo')} />
          </FormField>
        </div>
        <FormField
          id={`${id}-si`}
          label={t('insurance.policy.sumInsured')}
          error={errors.sumInsured}
          hint={t('insurance.policy.blankNoLimit')}
        >
          <RupeeInput id={`${id}-si`} {...form.register('sumInsured')} />
        </FormField>
        <FormField
          id={`${id}-cap`}
          label={t('insurance.policy.roomCapPerDay')}
          error={errors.roomRentCap}
          hint={t('insurance.policy.blankNoCap')}
        >
          <RupeeInput id={`${id}-cap`} {...form.register('roomRentCap')} />
        </FormField>
        <FormField id={`${id}-copay`} label={t('insurance.policy.copayPct')} error={errors.copay}>
          <Input id={`${id}-copay`} className="h-11" inputMode="decimal" {...form.register('copay')} />
        </FormField>
        <div className="space-y-1">
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" {...form.register('cashless')} />
            {t('insurance.policy.cashlessLabel')}
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" {...form.register('proportionate')} />
            {t('insurance.policy.proportionateLabel')}
          </label>
        </div>
      </div>
      <FormField
        id={`${id}-notes`}
        label={t('insurance.policy.notes')}
        hint={t('insurance.policy.notesHint')}
      >
        <Textarea id={`${id}-notes`} rows={2} {...form.register('eligibilityNotes')} />
      </FormField>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

// ---- the split -------------------------------------------------------------------------------------------------

/** Who pays what on the running bill (spec "room rent cap"): every figure from the API. */
export function SplitCard({ accountId }: { accountId: string }) {
  const { t } = useTranslation();
  const q = useGetAccountSplit(accountId);
  return (
    <section className="rounded-lg border p-4" aria-labelledby="split-title">
      <h2 id="split-title" className="mb-3 font-semibold">
        {t('insurance.split.title')}
      </h2>
      {q.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <SplitFigures split={q.data} />
      )}
    </section>
  );
}

export function SplitFigures({ split }: { split: InsuranceAccountSplit }) {
  const { t } = useTranslation();
  const s = split.split as typeof split.split | null; // null for a package scheme (open question 64)
  const approved = split.approved as number | null;
  const row = (
    label: string,
    paise: number,
    opts: { minus?: boolean; strong?: boolean; testId?: string } = {},
  ) => (
    <div
      className={`flex justify-between gap-4 py-1 ${opts.strong ? 'font-semibold' : ''}`}
      data-testid={opts.testId}
    >
      <dt>{label}</dt>
      <dd>
        <Money paise={opts.minus ? -paise : paise} />
      </dd>
    </div>
  );
  return (
    <div className="space-y-3">
      {split.enhancementDue && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t('insurance.split.enhancementDue')}
        </p>
      )}
      <dl className="divide-y text-sm">
        {row(t('insurance.split.billable'), split.billable, { strong: true })}
        {s && s.excluded > 0 && row(t('insurance.split.excluded'), s.excluded, { minus: true })}
        {s &&
          s.roomDifference > 0 &&
          row(t('insurance.split.roomDifference'), s.roomDifference, { minus: true })}
        {s &&
          s.proportionateDeduction > 0 &&
          row(
            t('insurance.split.proportionate', { pct: bpToPercentText(s.ratioBp) }),
            s.proportionateDeduction,
            { minus: true },
          )}
        {s && s.copay > 0 && row(t('insurance.split.copay'), s.copay, { minus: true })}
        {s && s.overLimit > 0 && row(t('insurance.split.overLimit'), s.overLimit, { minus: true })}
        {split.packageScheme && row(t('insurance.split.package'), split.packageAmount)}
        {row(
          t('insurance.split.insurer', { name: split.payer.name }),
          split.insuranceShare - split.hospitalAbsorbs,
          {
            strong: true,
            testId: 'insurer-share',
          },
        )}
        {split.hospitalAbsorbs > 0 && row(t('insurance.split.hospital'), split.hospitalAbsorbs)}
        {row(t('insurance.split.patient'), split.patientShare, { strong: true, testId: 'patient-share' })}
      </dl>
      <p className="text-xs text-muted-foreground">
        {!split.cashless && !split.packageScheme
          ? t('insurance.split.reimbursement')
          : approved !== null
            ? t('insurance.split.approved', { amount: `₹${paiseToInput(approved)}` })
            : t('insurance.split.notApproved')}
      </p>
    </div>
  );
}

// ---- pre-authorisation ----------------------------------------------------------------------------------------

function PreauthCard({
  account,
  preauths,
  live,
}: {
  account: BillingIpAccount;
  preauths: InsurancePreauth[];
  live: InsurancePreauth | null;
}) {
  const { t } = useTranslation();
  const has = usePermissions();
  const [starting, setStarting] = useState(false);
  const [action, setAction] = useState<InsurancePreauthActionAction | null>(null);
  const canAct = has('insurance.preauth');
  const older = preauths.filter((p) => p !== live);
  return (
    <section className="rounded-lg border p-4 lg:col-span-2" aria-labelledby="preauth-title">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 id="preauth-title" className="flex-1 font-semibold">
          {t('insurance.preauth.title')}
        </h2>
        {live && (
          <StatusBadge tone={PREAUTH_TONE[live.status]}>
            {t(`insurance.preauthStatus.${live.status}`)}
          </StatusBadge>
        )}
        {!live && canAct && account.status === 'OPEN' && (
          <Button className="min-h-11" onClick={() => setStarting(true)}>
            <FilePlus2 aria-hidden />
            {t('insurance.preauth.start')}
          </Button>
        )}
      </div>
      {!live ? (
        <p className="text-sm text-muted-foreground">{t('insurance.preauth.none')}</p>
      ) : (
        <div className="space-y-3">
          <dl className="grid gap-2 text-sm sm:grid-cols-4">
            <Fig label={t('insurance.preauth.estimate')}>
              <Money paise={live.estimate} />
            </Fig>
            <Fig label={t('insurance.preauth.approved')}>
              <Money paise={live.approved} />
            </Fig>
            <Fig label={t('insurance.preauth.diagnosis')}>
              {[live.icd10, live.procedure].filter(Boolean).join(' · ') || '—'}
            </Fig>
            <Fig label={t('insurance.preauth.payerRef')}>{live.payerRef ?? '—'}</Fig>
          </dl>
          {live.missingDocs.length > 0 && (
            <p className="text-sm text-amber-800">
              {t('insurance.preauth.missing')} {live.missingDocs.map((k) => docLabel(t, k)).join(', ')}
            </p>
          )}
          {canAct && (
            <div className="flex flex-wrap gap-2">
              {preauthActions(live).map((a) => (
                <Button
                  key={a}
                  variant={['approve', 'submit', 'reply'].includes(a) ? 'default' : 'outline'}
                  className="min-h-11"
                  onClick={() => setAction(a)}
                >
                  {a === 'submit' && <Send aria-hidden />}
                  {t(`insurance.preauth.action.${a}`)}
                </Button>
              ))}
            </div>
          )}
          <Timeline events={live.events} statusKey="preauthStatus" />
        </div>
      )}
      {older.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="min-h-11 cursor-pointer content-center">
            {t('insurance.preauth.older', { count: older.length })}
          </summary>
          <ul className="divide-y">
            {older.map((p) => (
              <li key={p.id} className="flex flex-wrap gap-2 py-1">
                <StatusBadge tone={PREAUTH_TONE[p.status]}>
                  {t(`insurance.preauthStatus.${p.status}`)}
                </StatusBadge>
                <Money paise={p.estimate} />
                <span className="text-muted-foreground">{formatDateTime(p.createdAt)}</span>
                <span>{p.events.at(-1)?.note}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {starting && <StartPreauthDialog accountId={account.id} onClose={() => setStarting(false)} />}
      {live && action && (
        <PreauthActionDialog preauth={live} action={action} onClose={() => setAction(null)} />
      )}
    </section>
  );
}

function Fig({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/** Status history with who and when (spec W4 "timeline with response times"). */
export function Timeline({
  events,
  statusKey,
}: {
  events: {
    action: string;
    toStatus: string;
    amount: number | null;
    note: string | null;
    actor: { name: string };
    at: string;
  }[];
  statusKey: 'preauthStatus' | 'claimStatus';
}) {
  const { t } = useTranslation();
  return (
    <ol className="space-y-1 border-l-2 pl-3 text-sm" aria-label={t('insurance.timeline')}>
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`}>
          <span className="font-medium">{t(`insurance.${statusKey}.${e.toStatus}`)}</span>
          {e.amount !== null && (
            <>
              {' · '}
              <Money paise={e.amount} />
            </>
          )}
          <span className="text-muted-foreground">
            {' · '}
            {e.actor.name} · {formatDateTime(e.at)}
          </span>
          {e.note && <span className="block whitespace-pre-line">{e.note}</span>}
        </li>
      ))}
    </ol>
  );
}

const StartSchema = z.object({
  estimate: z.string().refine((v) => (parseRupees(v) ?? 0) > 0, 'billing.pay.errors.amount'),
  icd10: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^$|^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/, 'insurance.preauth.errors.icd10'),
  procedure: z.string().trim().max(200),
  note: z.string().trim().max(500),
});
type StartValues = z.infer<typeof StartSchema>;

function StartPreauthDialog({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreatePreauth();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<StartValues>({
    resolver: zodResolver(StartSchema),
    defaultValues: { estimate: '', icd10: '', procedure: '', note: '' },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await create.mutateAsync({
        id: accountId,
        data: {
          estimate: parseRupees(v.estimate)!,
          icd10: v.icd10 || null,
          procedure: v.procedure || null,
          note: v.note || null,
        },
      });
      toast.success(t('insurance.preauth.started'));
      void invalidateInsurance(queryClient);
      onClose();
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { estimate: true, icd10: true, procedure: true } }));
    }
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('insurance.preauth.start')}
      submitLabel={t('common.save')}
      pending={create.isPending}
      onSubmit={() => void submit()}
    >
      <FormField id={`${id}-est`} label={t('insurance.preauth.estimate')} error={errors.estimate}>
        <RupeeInput id={`${id}-est`} autoFocus {...form.register('estimate')} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-icd`} label={t('insurance.preauth.icd10')} error={errors.icd10}>
          <Input id={`${id}-icd`} className="h-11" placeholder="K35.8" {...form.register('icd10')} />
        </FormField>
        <FormField id={`${id}-proc`} label={t('insurance.preauth.procedure')} error={errors.procedure}>
          <Input id={`${id}-proc`} className="h-11" {...form.register('procedure')} />
        </FormField>
      </div>
      <FormField id={`${id}-note`} label={t('insurance.note')}>
        <Textarea id={`${id}-note`} rows={2} {...form.register('note')} />
      </FormField>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

type StepValues = { amount: string; payerRef: string; note: string };

/** One step of the pre-auth: the payer's answer (approve / query / reject) or the desk's request. */
export function PreauthActionDialog({
  preauth,
  action,
  onClose,
}: {
  preauth: InsurancePreauth;
  action: InsurancePreauthActionAction;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const act = usePreauthAction();
  const needsAmount = AMOUNT_REQUIRED.includes(action);
  const asksAmount = needsAmount || AMOUNT_ASKED.includes(action);
  const needsNote = NOTE_REQUIRED.includes(action);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<StepValues>({
    resolver: zodResolver(preauthStepSchema(action)),
    defaultValues: {
      amount: needsAmount && preauth.approved > 0 ? paiseToInput(preauth.approved) : '',
      payerRef: preauth.payerRef ?? '',
      note: '',
    },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    const paise = v.amount.trim() ? parseRupees(v.amount) : null;
    try {
      await act.mutateAsync({
        id: preauth.id,
        data: {
          action,
          ...(paise ? { amount: paise } : {}),
          payerRef: v.payerRef || null,
          note: v.note || null,
        },
      });
      toast.success(t('insurance.preauth.moved', { status: t(`insurance.preauth.action.${action}`) }));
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
      title={t(`insurance.preauth.action.${action}`)}
      description={t(`insurance.preauth.actionHint.${action}`)}
      submitLabel={t(`insurance.preauth.action.${action}`)}
      pending={act.isPending}
      onSubmit={() => void submit()}
    >
      {asksAmount && (
        <FormField
          id={`${id}-amount`}
          label={needsAmount ? t('insurance.preauth.approvedTotal') : t('insurance.preauth.amountAsked')}
          error={errors.amount}
        >
          <RupeeInput id={`${id}-amount`} autoFocus {...form.register('amount')} />
        </FormField>
      )}
      {['submit', 'approve', 'reply', 'enhance', 'final'].includes(action) && (
        <FormField
          id={`${id}-ref`}
          label={t('insurance.preauth.payerRef')}
          hint={t('insurance.preauth.payerRefHint')}
        >
          <Input id={`${id}-ref`} className="h-11" {...form.register('payerRef')} />
        </FormField>
      )}
      <FormField
        id={`${id}-note`}
        label={needsNote ? t('insurance.reason') : t('insurance.note')}
        error={errors.note}
      >
        <Textarea id={`${id}-note`} rows={3} autoFocus={!asksAmount} {...form.register('note')} />
      </FormField>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

// ---- documents -------------------------------------------------------------------------------------------------

function DocumentsCard({
  account,
  data,
  payer,
  live,
}: {
  account: BillingIpAccount;
  data: InsuranceAccountInsurance;
  payer: InsurancePayer | null;
  live: InsurancePreauth | null;
}) {
  const { t } = useTranslation();
  const id = useId();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const canUpload = has('insurance.preauth') || has('insurance.claim.manage');
  const kinds = docKinds(payer?.preauthDocs ?? [], payer?.claimDocs ?? []);
  const [kind, setKind] = useState(kinds[0] ?? 'OTHER');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const have = new Set(data.documents.map((d) => d.kind));
  const asked = [...new Set([...(payer?.preauthDocs ?? []), ...(payer?.claimDocs ?? [])])].filter(
    (k) => k !== 'FINAL_BILL',
  );

  const upload = async () => {
    if (!file) return;
    if (!DOC_TYPES.includes(file.type)) return setError(t('insurance.doc.badType'));
    if (file.size > DOC_MAX_BYTES) return setError(t('insurance.doc.tooBig'));
    setBusy(true);
    setError(null);
    try {
      await uploadInsuranceDocument(account.id, { kind, ...(live ? { preauthId: live.id } : {}) }, file);
      toast.success(t('insurance.doc.uploaded', { kind: docLabel(t, kind) }));
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await invalidateInsurance(queryClient);
    } catch (err) {
      setError(insuranceErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border p-4" aria-labelledby="docs-title">
      <h2 id="docs-title" className="mb-3 font-semibold">
        {t('insurance.doc.title')}
      </h2>
      {asked.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label={t('insurance.doc.checklist')}>
          {asked.map((k) => (
            <li key={k}>
              <StatusBadge tone={have.has(k) ? 'success' : 'warning'}>
                {have.has(k) ? '✓ ' : '○ '}
                {docLabel(t, k)}
              </StatusBadge>
            </li>
          ))}
        </ul>
      )}
      {data.documents.length === 0 ? (
        <p className="mb-3 text-sm text-muted-foreground">{t('insurance.doc.none')}</p>
      ) : (
        <ul className="mb-3 divide-y">
          {data.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
              <a
                href={d.url}
                target="_blank"
                rel="noreferrer"
                className="min-h-11 flex-1 content-center underline"
              >
                {docLabel(t, d.kind)}
              </a>
              <span className="text-xs text-muted-foreground">
                {d.uploadedBy.name} · {formatDateTime(d.uploadedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <div className="flex flex-wrap items-end gap-2">
          <FormField id={`${id}-kind`} label={t('insurance.doc.kind')}>
            <NativeSelect
              id={`${id}-kind`}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              options={kinds.map((k) => [k, docLabel(t, k)])}
            />
          </FormField>
          <FormField id={`${id}-file`} label={t('insurance.doc.file')}>
            <Input
              id={`${id}-file`}
              ref={fileRef}
              type="file"
              accept={DOC_TYPES.join(',')}
              className="h-11"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
          <Button className="min-h-11" disabled={!file || busy} onClick={() => void upload()}>
            <Upload aria-hidden />
            {t('insurance.doc.upload')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

// ---- claims ----------------------------------------------------------------------------------------------------

function ClaimsCard({ data }: { data: InsuranceAccountInsurance }) {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border p-4" aria-labelledby="claims-title">
      <h2 id="claims-title" className="mb-3 font-semibold">
        {t('insurance.claim.title')}
      </h2>
      {data.claims.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ShieldOff aria-hidden className="size-4" />
          {t('insurance.claim.noneYet')}
        </p>
      ) : (
        <ul className="divide-y">
          {data.claims.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 py-2">
              <Link
                to={`/billing/insurance/claims/${c.id}`}
                className="min-h-11 content-center font-mono underline"
              >
                {c.claimNo}
              </Link>
              <StatusBadge tone={CLAIM_TONE[c.status]}>{t(`insurance.claimStatus.${c.status}`)}</StatusBadge>
              <span className="ml-auto text-sm">
                {t('insurance.claim.expected')} <Money paise={c.expected} /> ·{' '}
                {t('insurance.claim.outstanding')} <Money paise={c.outstanding} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
