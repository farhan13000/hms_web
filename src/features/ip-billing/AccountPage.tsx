import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  FilePlus2,
  Package,
  PiggyBank,
  Printer,
  ReceiptIndianRupee,
  ShieldCheck,
  Undo2,
  Wallet,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  cancelBillingIpCharge,
  getBillingIpInterimBillPdf,
  useGetBillingIpAccount,
  useGetBillingIpAccountByAdmission,
  useListBillingIpCharges,
} from '@/api/generated/billing-ip/billing-ip';
import type { BillingIpAccount, BillingIpChargeLine, BillingPayment } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PrintPdfButton, PrintReceiptButton } from '@/features/billing/PrintButtons';
import { RefundActions } from '@/features/billing/RefundDialogs';
import { bpText, invoiceTone, refundTone } from '@/features/billing/utils';
import { formatDate, formatDateTime } from '@/lib/format';
import { AddChargeDialog, DepositDialog, DepositRefundDialog, PackageDialog, PayerDialog } from './dialogs';
import { DischargePanel } from './DischargePanel';
import {
  ACCOUNT_TONE,
  balanceKind,
  byDay,
  byGroup,
  dayText,
  groupLabel,
  invalidateBilling,
  ipBillingErrorText,
  type LineGroup,
} from './utils';

type Open = 'deposit' | 'charge' | 'package' | 'payer' | 'refund' | null;

/**
 * /billing/ip/:admissionId (also /billing/ip/accounts/:accountId): the patient's running bill (spec W3) and the
 * discharge billing desk (W5). Every figure comes from the API; each one can be traced to its charge lines.
 */
export function AccountPage() {
  const { admissionId, accountId } = useParams();
  const byAdmission = useGetBillingIpAccountByAdmission(admissionId ?? '', {
    query: { enabled: !!admissionId },
  });
  const byId = useGetBillingIpAccount(accountId ?? '', { query: { enabled: !!accountId } });
  const query = admissionId ? byAdmission : byId;
  if (query.isPending) return <Skeleton className="h-96 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <Account account={query.data} />;
}

function Account({ account }: { account: BillingIpAccount }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const [open, setOpen] = useState<Open>(null);
  const [lastDeposit, setLastDeposit] = useState<BillingPayment | null>(null);
  const open_ = account.status === 'OPEN';
  const desk = has('billing.ip.finalise');
  const close = () => setOpen(null);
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
            <Link
              to={`/ipd/admissions/${account.admission.id}`}
              className="font-mono font-semibold underline"
            >
              {account.admission.ipNo}
            </Link>
            {p && ` · ${p.uhid}`}
            {account.admission.bed && ` · ${account.admission.bed.wardName} / ${account.admission.bed.code}`}
            {` · ${t('ipBilling.admitted', { date: formatDate(account.admission.admittedAt) })}`}
            {account.admission.dischargedAt &&
              ` · ${t('ipBilling.discharged', { date: formatDate(account.admission.dischargedAt) })}`}
          </>
        }
        actions={
          <>
            {open_ && has('billing.ip.deposit') && (
              <Button className="min-h-11" onClick={() => setOpen('deposit')}>
                <PiggyBank aria-hidden />
                {t('ipBilling.deposit.open')}
              </Button>
            )}
            {open_ && desk && (
              <>
                <Button variant="outline" className="min-h-11" onClick={() => setOpen('charge')}>
                  <FilePlus2 aria-hidden />
                  {t('ipBilling.charge.open')}
                </Button>
                <Button variant="outline" className="min-h-11" onClick={() => setOpen('package')}>
                  <Package aria-hidden />
                  {t('ipBilling.package.open')}
                </Button>
                <Button variant="outline" className="min-h-11" onClick={() => setOpen('payer')}>
                  <Building2 aria-hidden />
                  {t('ipBilling.payer.open')}
                </Button>
              </>
            )}
            {has('insurance.view') && (
              <Button asChild variant="outline" className="min-h-11">
                <Link to={`/billing/insurance/cases/${account.id}`}>
                  <ShieldCheck aria-hidden />
                  {t('ipBilling.insurance.open')}
                </Link>
              </Button>
            )}
            <PrintPdfButton
              load={() => getBillingIpInterimBillPdf(account.id)}
              title={account.admission.ipNo}
              label={t('ipBilling.interim')}
            />
          </>
        }
      />

      {account.insurance?.enhancementDue && (
        <p role="alert" className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900">
          {t('ipBilling.insurance.enhancementDue')}
        </p>
      )}

      {(account.corporate || account.package || account.insurance) && (
        <p className="flex flex-wrap gap-2 text-sm">
          {account.insurance && (
            <StatusBadge tone="info">
              {t('ipBilling.insurance.badge', { name: account.insurance.payer.name })}
            </StatusBadge>
          )}
          {account.corporate && (
            <StatusBadge tone="info">
              {t('ipBilling.payer.badge', { name: account.corporate.name })}
            </StatusBadge>
          )}
          {account.package && (
            <StatusBadge tone="info">
              {t('ipBilling.package.badge', { name: account.package.name })}
            </StatusBadge>
          )}
        </p>
      )}

      {lastDeposit && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-billing/40 bg-billing/5 p-3">
          <span>
            {t('ipBilling.deposit.saved', { no: lastDeposit.receiptNo })} ·{' '}
            <Money paise={lastDeposit.amount} />
          </span>
          <PrintReceiptButton payment={lastDeposit} />
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-11"
            aria-label={t('ipBilling.close')}
            onClick={() => setLastDeposit(null)}
          >
            <X aria-hidden />
          </Button>
        </div>
      )}

      <Summary account={account} />

      <DischargePanel account={account} onRefund={() => setOpen('refund')} />

      <Tabs defaultValue="department">
        <TabsList className="flex-wrap">
          <TabsTrigger value="department" className="min-h-11">
            {t('ipBilling.tabs.department')}
          </TabsTrigger>
          <TabsTrigger value="day" className="min-h-11">
            {t('ipBilling.tabs.day')}
          </TabsTrigger>
          <TabsTrigger value="money" className="min-h-11">
            {t('ipBilling.tabs.money')}
          </TabsTrigger>
          <TabsTrigger value="bills" className="min-h-11">
            {t('ipBilling.tabs.bills', { count: account.invoices.length })}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="department">
          <Charges account={account} view="department" />
        </TabsContent>
        <TabsContent value="day">
          <Charges account={account} view="day" />
        </TabsContent>
        <TabsContent value="money">
          <DepositsTab account={account} />
        </TabsContent>
        <TabsContent value="bills">
          <Bills account={account} />
        </TabsContent>
      </Tabs>

      {open === 'deposit' && (
        <DepositDialog
          account={account}
          open
          onClose={close}
          onSaved={(payment) => {
            setLastDeposit(payment);
            close();
          }}
        />
      )}
      {open === 'charge' && <AddChargeDialog account={account} open onClose={close} />}
      {open === 'package' && <PackageDialog account={account} open onClose={close} />}
      {open === 'payer' && <PayerDialog account={account} open onClose={close} />}
      {open === 'refund' && <DepositRefundDialog account={account} open onClose={close} />}
    </div>
  );
}

/** The figures at the top (spec W3 step 1). All from the API's summary; nothing is added up here. */
function Summary({ account }: { account: BillingIpAccount }) {
  const { t } = useTranslation();
  const s = account.summary;
  const kind = balanceKind(s);
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={t('ipBilling.summary.title')}>
      <Figure label={t('ipBilling.summary.charges')} paise={s.charges} />
      {s.packageIncluded > 0 && (
        <Figure label={t('ipBilling.summary.packageIncluded')} paise={-s.packageIncluded} />
      )}
      <Figure label={t('ipBilling.summary.gst')} paise={s.gst} />
      <Figure label={t('ipBilling.summary.billable')} paise={s.billable} strong />
      {s.companyShare > 0 && <Figure label={t('ipBilling.summary.companyShare')} paise={s.companyShare} />}
      {s.insuranceShare > 0 && (
        <Figure
          label={t('ipBilling.summary.insuranceShare')}
          paise={s.insuranceShare}
          hint={s.hospitalAbsorbs > 0 ? t('ipBilling.summary.hospitalAbsorbs') : undefined}
          hintPaise={s.hospitalAbsorbs > 0 ? s.hospitalAbsorbs : undefined}
        />
      )}
      <Figure label={t('ipBilling.summary.patientShare')} paise={s.patientShare} />
      <Figure
        label={t('ipBilling.summary.deposits')}
        paise={s.deposits}
        hint={t('ipBilling.summary.depositsLeft')}
        hintPaise={s.depositsLeft}
      />
      <Figure
        label={t(`ipBilling.summary.balance_${kind}`)}
        paise={Math.abs(s.balance)}
        strong
        tone={kind === 'due' ? 'text-destructive' : kind === 'refund' ? 'text-emerald-700' : undefined}
        testId="balance"
      />
    </dl>
  );
}

function Figure({
  label,
  paise,
  strong,
  tone,
  hint,
  hintPaise,
  testId,
}: {
  label: string;
  paise: number;
  strong?: boolean;
  tone?: string;
  hint?: string;
  hintPaise?: number;
  testId?: string;
}) {
  return (
    <div className="rounded-lg border p-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={`text-lg ${strong ? 'font-semibold' : ''} ${tone ?? ''}`} data-testid={testId}>
        <Money paise={paise} />
      </dd>
      {hint !== undefined && hintPaise !== undefined && (
        <dd className="text-sm text-muted-foreground">
          {hint} <Money paise={hintPaise} />
        </dd>
      )}
    </div>
  );
}

/** The running bill line by line, by department or by day (spec W3 step 2). A reversed day is cancelled here. */
function Charges({ account, view }: { account: BillingIpAccount; view: 'department' | 'day' }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const lines = useListBillingIpCharges(account.id);
  const [cancelling, setCancelling] = useState<BillingIpChargeLine | null>(null);
  const [busy, setBusy] = useState(false);
  if (lines.isPending) return <Skeleton className="h-48 w-full" />;
  if (lines.isError) return <ErrorState error={lines.error} onRetry={() => void lines.refetch()} />;
  const items = lines.data.items;
  if (items.length === 0) return <EmptyState icon={ReceiptIndianRupee} title={t('ipBilling.noCharges')} />;
  const groups: LineGroup[] = view === 'day' ? byDay(items) : byGroup(items);
  const canCancel = account.status === 'OPEN' && has('billing.ip.finalise');
  return (
    <div className="space-y-3">
      {groups.map((g) => (
        <section key={g.key} className="rounded-lg border" aria-label={title(g.key)}>
          <h3 className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2 font-medium">
            <span>{title(g.key)}</span>
            <Money paise={g.amount} />
          </h3>
          <ul className="divide-y">
            {g.lines.map((l) => (
              <li key={l.chargeId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block">{l.description}</span>
                  <span className="block text-muted-foreground">
                    {view === 'day' ? groupLabel(t, l.group) : dayText(l.serviceDate)} ·{' '}
                    {formatDateTime(l.createdAt)}
                    {l.includedQty > 0 && ` · ${t('ipBilling.inPackage', { n: l.includedQty })}`}
                    {l.payer === 'COMPANY' && ` · ${t('ipBilling.companyPays')}`}
                    {l.gstRateBp > 0 && ` · GST ${bpText(l.gstRateBp)}`}
                  </span>
                </span>
                <span className="tabular-nums">
                  {l.qty} × <Money paise={l.rate} />
                </span>
                <Money paise={l.amount} className="w-28 text-right font-medium" />
                {l.status === 'BILLED' ? (
                  <StatusBadge tone="neutral">{t('ipBilling.billed')}</StatusBadge>
                ) : (
                  canCancel && (
                    <Button
                      variant="ghost"
                      className="min-h-11"
                      aria-label={t('ipBilling.cancelCharge', { name: l.description })}
                      onClick={() => setCancelling(l)}
                    >
                      <Undo2 aria-hidden />
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={t('ipBilling.cancelTitle', { name: cancelling?.description ?? '' })}
        confirmLabel={t('ipBilling.cancelConfirm')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => {
          if (!cancelling) return;
          setBusy(true);
          cancelBillingIpCharge(account.id, cancelling.chargeId, { reason })
            .then(
              () => {
                toast.success(t('ipBilling.cancelled'));
                setCancelling(null);
                void invalidateBilling(queryClient);
              },
              (err: unknown) => toast.error(ipBillingErrorText(t, err)),
            )
            .finally(() => setBusy(false));
        }}
      />
    </div>
  );

  function title(key: string) {
    return view === 'day' ? dayText(key) : groupLabel(t, key);
  }
}

/** Deposits (with their receipts) and refunds of the account. */
function DepositsTab({ account }: { account: BillingIpAccount }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  if (account.deposits.length === 0 && account.refunds.length === 0) {
    return <EmptyState icon={Wallet} title={t('ipBilling.noDeposits')} />;
  }
  return (
    <div className="space-y-4">
      <Block title={t('ipBilling.deposits')}>
        {account.deposits.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span className="font-mono">{d.receiptNo}</span>
            <span className="text-sm text-muted-foreground">
              {t(`billing.mode.${d.mode}`)} · {formatDateTime(d.receivedAt)}
            </span>
            <Money paise={d.amount} className="ml-auto font-medium" />
            <PrintReceiptButton payment={d} />
          </li>
        ))}
      </Block>
      {account.refunds.length > 0 && (
        <Block title={t('ipBilling.refunds')}>
          {account.refunds.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="font-mono">{r.refundNo ?? '—'}</span>
              <StatusBadge tone={refundTone[r.status] ?? 'neutral'}>
                {t(`billing.refundStatus.${r.status}`)}
              </StatusBadge>
              <span className="text-sm text-muted-foreground">“{r.reason}”</span>
              <Money paise={r.amount} className="ml-auto font-medium" />
              <RefundActions
                refund={r}
                canDecide={has('billing.refund')}
                canPay={has('billing.collect')}
                onDone={() => void invalidateBilling(queryClient)}
              />
            </li>
          ))}
        </Block>
      )}
    </div>
  );
}

function Bills({ account }: { account: BillingIpAccount }) {
  const { t } = useTranslation();
  if (account.invoices.length === 0) return <EmptyState icon={Printer} title={t('ipBilling.noBills')} />;
  return (
    <Block title={t('ipBilling.bills')}>
      {account.invoices.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
          <Link to={`/billing/bills/${i.id}`} className="min-h-11 content-center font-mono underline">
            {i.invoiceNo ?? t('ipBilling.draftNo')}
          </Link>
          <StatusBadge tone={i.kind === 'CORPORATE' ? 'info' : 'neutral'}>
            {t(`ipBilling.kind.${i.kind}`, { defaultValue: i.kind })}
          </StatusBadge>
          <StatusBadge tone={invoiceTone[i.status] ?? 'neutral'}>
            {t(`billing.status.${i.status}`, { defaultValue: i.status })}
          </StatusBadge>
          <span className="ml-auto text-sm">
            {t('ipBilling.net')} <Money paise={i.totals.net} className="font-medium" />
            {i.totals.due > 0 && (
              <>
                {' · '}
                {t('ipBilling.due')} <Money paise={i.totals.due} className="font-medium text-destructive" />
              </>
            )}
          </span>
        </li>
      ))}
    </Block>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border" aria-label={title}>
      <h3 className="border-b bg-muted/40 px-3 py-2 font-medium">{title}</h3>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}
