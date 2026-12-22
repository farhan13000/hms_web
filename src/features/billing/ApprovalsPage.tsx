import { CheckCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  useApproveBillingShift,
  useDecideBillingDiscount,
  useListBillingDiscountRequests,
  useListBillingRefunds,
  useListBillingShifts,
} from '@/api/generated/billing/billing';
import type { BillingDiscountRequest, BillingShift } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { RefundActions } from './RefundDialogs';
import { ShiftModeTable } from './ShiftForms';
import { useUserNames } from './useUserNames';
import { bpText } from './utils';

const decisionError = (t: (k: string) => string, error: unknown) => {
  const code = problemOf(error)?.code;
  if (code === 'SAME_USER') return t('billing.approvals.sameUser');
  if (code === 'APPROVAL_LIMIT') return t('billing.approvals.overLimit');
  if (code === 'ALREADY_DECIDED') return t('billing.approvals.alreadyDecided');
  return applyApiError({ setError: () => undefined }, error);
};

/**
 * /billing/approvals: what waits for someone other than the person who started it (spec W6, W7, F9): discounts
 * above a limit, refunds to approve, shifts closed with a difference. Each part shows only with its permission.
 * Approved refunds are paid out by the cashier from the Shift page.
 */
export function ApprovalsPage() {
  const { t } = useTranslation();
  const discounts = usePermission('billing.discount.approve');
  const refunds = usePermission('billing.refund');
  const shifts = usePermission('billing.shift.approve');
  const none = !discounts && !refunds && !shifts;
  return (
    <div className="space-y-4">
      <PageHeader title={t('billing.approvals.title')} description={t('billing.approvals.description')} />
      {none && <EmptyState icon={CheckCheck} title={t('billing.approvals.nothingForYou')} />}
      {discounts && <DiscountRequests />}
      {refunds && <Refunds status="REQUESTED" canDecide canPay={false} />}
      {shifts && <ShiftApprovals />}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function DiscountRequests() {
  const { t } = useTranslation();
  const list = useListBillingDiscountRequests({ status: 'PENDING' }, { query: { refetchInterval: 30_000 } });
  const items = list.data?.items ?? [];
  const name = useUserNames(items.map((r) => r.requestedById));
  return (
    <Section title={t('billing.approvals.discounts')}>
      {list.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{t('billing.approvals.noneWaiting')}</p>
      ) : (
        <ul className="divide-y">
          {items.map((r) => (
            <DiscountItem
              key={r.id}
              request={r}
              requester={name(r.requestedById)}
              onDone={() => void list.refetch()}
            />
          ))}
        </ul>
      )}
    </Section>
  );
}

function DiscountItem({
  request: r,
  requester,
  onDone,
}: {
  request: BillingDiscountRequest;
  requester: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const decide = useDecideBillingDiscount();
  const [rejecting, setRejecting] = useState(false);
  const run = async (approve: boolean, note?: string) => {
    try {
      await decide.mutateAsync({ id: r.id, data: { approve, ...(note ? { note } : {}) } });
      toast.success(approve ? t('billing.approvals.approved') : t('billing.approvals.rejected'));
      setRejecting(false);
      onDone();
    } catch (error) {
      toast.error(decisionError(t, error));
    }
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="space-y-0.5">
        <p className="font-medium">
          <Money paise={r.amount} /> · {bpText(r.basisPoints)} · {t(`billing.discount.reasons.${r.reason}`)}
        </p>
        <p className="text-sm text-muted-foreground">
          {t('billing.approvals.askedBy', { name: requester, at: formatDateTime(r.createdAt) })}
          {r.lines.length > 0 && ` · ${t('billing.approvals.lineCount', { count: r.lines.length })}`}
        </p>
        {r.note && <p className="text-sm">“{r.note}”</p>}
        <Link
          to={`/billing/bills/${r.invoiceId}`}
          className="text-sm text-billing underline-offset-4 hover:underline"
        >
          {t('billing.approvals.openBill')}
        </Link>
      </div>
      <div className="flex gap-2">
        <Button className="min-h-11" disabled={decide.isPending} onClick={() => void run(true)}>
          {t('billing.approve')}
        </Button>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={decide.isPending}
          onClick={() => setRejecting(true)}
        >
          {t('billing.reject')}
        </Button>
      </div>
      <ReasonDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('billing.approvals.rejectDiscount')}
        confirmLabel={t('billing.reject')}
        pending={decide.isPending}
        onConfirm={(note) => void run(false, note)}
      />
    </li>
  );
}

export function Refunds({
  status,
  canDecide,
  canPay,
}: {
  status: 'REQUESTED' | 'APPROVED';
  canDecide: boolean;
  canPay: boolean;
}) {
  const { t } = useTranslation();
  const list = useListBillingRefunds({ status }, { query: { refetchInterval: 30_000 } });
  const items = list.data?.items ?? [];
  const name = useUserNames(items.flatMap((r) => [r.requestedById, r.decidedById]));
  return (
    <Section
      title={
        status === 'REQUESTED' ? t('billing.approvals.refundsToDecide') : t('billing.approvals.refundsToPay')
      }
    >
      {list.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{t('billing.approvals.noneWaiting')}</p>
      ) : (
        <ul className="divide-y">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="space-y-0.5">
                <p className="font-medium">
                  <Money paise={r.amount} /> · {t(`billing.mode.${r.mode}`)}
                </p>
                <p className="text-sm">“{r.reason}”</p>
                <p className="text-sm text-muted-foreground">
                  {t('billing.refund.askedBy', { name: name(r.requestedById) })}
                  {r.decidedById && ` · ${t('billing.refund.decidedBy', { name: name(r.decidedById) })}`}
                </p>
                <Link
                  to={
                    r.invoiceId
                      ? `/billing/bills/${r.invoiceId}`
                      : `/billing/ip/accounts/${r.accountId ?? ''}`
                  }
                  className="text-sm text-billing underline-offset-4 hover:underline"
                >
                  {r.invoiceId ? t('billing.approvals.openBill') : t('billing.approvals.openAccount')}
                </Link>
              </div>
              <RefundActions
                refund={r}
                canDecide={canDecide}
                canPay={canPay}
                onDone={() => void list.refetch()}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function ShiftApprovals() {
  const { t } = useTranslation();
  const list = useListBillingShifts({ status: 'PENDING_APPROVAL' }, { query: { refetchInterval: 60_000 } });
  const items = list.data?.items ?? [];
  const name = useUserNames(items.map((s) => s.userId));
  return (
    <Section title={t('billing.approvals.shifts')}>
      {list.isLoading ? (
        <Skeleton className="h-20 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{t('billing.approvals.noneWaiting')}</p>
      ) : (
        <ul className="divide-y">
          {items.map((s) => (
            <ShiftItem key={s.id} shift={s} cashier={name(s.userId)} onDone={() => void list.refetch()} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function ShiftItem({ shift, cashier, onDone }: { shift: BillingShift; cashier: string; onDone: () => void }) {
  const { t } = useTranslation();
  const approve = useApproveBillingShift();
  return (
    <li className="grid gap-3 py-3 md:grid-cols-[1fr_20rem_auto] md:items-start">
      <div className="space-y-0.5">
        <p className="font-medium">
          {cashier} · {t('billing.shift.difference')}:{' '}
          <Money paise={shift.difference ?? 0} className="text-destructive" />
        </p>
        <p className="text-sm text-muted-foreground">
          {formatDateTime(shift.openedAt)} – {shift.closedAt ? formatDateTime(shift.closedAt) : ''}
        </p>
        {shift.differenceReason && <p className="text-sm">“{shift.differenceReason}”</p>}
      </div>
      <ShiftModeTable expected={shift.expected} counted={shift.counted} />
      <Button
        className="min-h-11"
        disabled={approve.isPending}
        onClick={() =>
          approve.mutateAsync({ id: shift.id, data: {} }).then(
            () => {
              toast.success(t('billing.approvals.approved'));
              onDone();
            },
            (error: unknown) => toast.error(decisionError(t, error)),
          )
        }
      >
        {t('billing.approve')}
      </Button>
    </li>
  );
}
