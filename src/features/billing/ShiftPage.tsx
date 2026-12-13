import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  getGetCurrentBillingShiftQueryKey,
  useGetCurrentBillingShift,
} from '@/api/generated/billing/billing';
import type { BillingShift } from '@/api/generated/model';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';
import { Refunds } from './ApprovalsPage';
import { CloseShiftForm, OpenShiftForm, ShiftModeTable } from './ShiftForms';
import { shiftTone } from './utils';

/** /billing/shift: the cashier's own shift (spec W7). Open with the float, watch the totals, close with a count. */
export function ShiftPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const current = useGetCurrentBillingShift({ query: { refetchInterval: 30_000 } });
  const [closed, setClosed] = useState<BillingShift | null>(null);

  if (current.isLoading) return <Skeleton className="h-64 w-full" />;
  if (current.isError) return <ErrorState error={current.error} onRetry={() => void current.refetch()} />;
  const shift = current.data?.shift ?? null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('billing.shift.title')}
        actions={
          shift && (
            <Button variant="outline" className="min-h-11" onClick={() => void current.refetch()}>
              <RefreshCw aria-hidden />
              {t('billing.shift.refresh')}
            </Button>
          )
        }
      />
      {closed && <ClosedResult shift={closed} />}
      {!shift ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('billing.shift.none')}</CardTitle>
          </CardHeader>
          <CardContent>
            <OpenShiftForm onOpened={() => setClosed(null)} />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {t('billing.shift.current')}
                <StatusBadge tone={shiftTone[shift.status] ?? 'neutral'}>
                  {t(`billing.shiftStatus.${shift.status}`)}
                </StatusBadge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>{t('billing.shift.openedAt', { at: formatDateTime(shift.openedAt) })}</p>
              <p>
                {t('billing.shift.openingCash')}: <Money paise={shift.openingCash} />
              </p>
              <p>{t('billing.shift.payments', { count: shift.paymentCount })}</p>
              <ShiftModeTable expected={shift.expected} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('billing.shift.close')}</CardTitle>
            </CardHeader>
            <CardContent>
              <CloseShiftForm
                shift={shift}
                onClosed={(s) => {
                  setClosed(s);
                  void queryClient.invalidateQueries({ queryKey: getGetCurrentBillingShiftQueryKey() });
                }}
              />
            </CardContent>
          </Card>
        </div>
      )}
      {shift && <Refunds status="APPROVED" canDecide={false} canPay />}
    </div>
  );
}

function ClosedResult({ shift }: { shift: BillingShift }) {
  const { t } = useTranslation();
  const waiting = shift.status === 'PENDING_APPROVAL';
  return (
    <div
      role="status"
      data-testid="shift-closed"
      className={
        waiting
          ? 'space-y-2 rounded-md bg-amber-50 p-3 text-amber-900'
          : 'space-y-2 rounded-md bg-emerald-50 p-3 text-emerald-900'
      }
    >
      <p className="font-medium">
        {waiting ? t('billing.shift.closedWaiting') : t('billing.shift.closedOk')}{' '}
        {t('billing.shift.difference')}: <Money paise={shift.difference ?? 0} />
      </p>
      <ShiftModeTable expected={shift.expected} counted={shift.counted} />
    </div>
  );
}
