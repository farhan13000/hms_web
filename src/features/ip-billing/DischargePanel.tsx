import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, FileCheck2, FileText, HandCoins, LockOpen, ShieldCheck } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  useClearBillingIpAccount,
  useGetBillingIpChecklist,
  useMakeBillingIpBill,
  useReopenBillingIpAccount,
} from '@/api/generated/billing-ip/billing-ip';
import type { BillingIpAccount } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { Money } from '@/components/hms/Money';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { FinaliseDialog } from './dialogs';
import { draftsOf, invalidateBilling, ipBillingErrorText, newKey, patientDue } from './utils';

/**
 * Discharge billing (spec W5): the checklist, then make the draft bill(s), finalise, take what is still due at the
 * bill page, refund what is left of the deposits, clear billing for discharge. Reopen undoes a finalised bill
 * (credit notes) when something was missed.
 */
export function DischargePanel({ account, onRefund }: { account: BillingIpAccount; onRefund: () => void }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const checklist = useGetBillingIpChecklist(account.id);
  const make = useMakeBillingIpBill();
  const clear = useClearBillingIpAccount();
  const reopen = useReopenBillingIpAccount();
  const makeKey = useRef(newKey());
  const [finalising, setFinalising] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const desk = has('billing.ip.finalise');
  const drafts = draftsOf(account);
  const due = patientDue(account);
  const done = () => void invalidateBilling(queryClient);
  const fail = (err: unknown) => toast.error(ipBillingErrorText(t, err));

  return (
    <section
      className="space-y-3 rounded-lg border border-billing/40 p-4"
      aria-label={t('ipBilling.discharge.title')}
    >
      <h2 className="font-semibold text-billing">{t('ipBilling.discharge.title')}</h2>
      {checklist.isPending ? (
        <Skeleton className="h-16 w-full" />
      ) : checklist.isError ? (
        <p className="text-sm text-destructive">{ipBillingErrorText(t, checklist.error)}</p>
      ) : (
        <ul className="grid gap-1 sm:grid-cols-2">
          {checklist.data.items.map((i) => {
            const flagged = pending.includes(i.code);
            return (
              <li
                key={i.code}
                className={`flex items-start gap-2 text-sm ${flagged ? 'font-medium text-destructive' : ''}`}
              >
                {i.ok ? (
                  <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-700" />
                ) : (
                  <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <span>
                  <span className="sr-only">
                    {i.ok ? t('ipBilling.discharge.ok') : t('ipBilling.discharge.open')}:{' '}
                  </span>
                  {t(`ipBilling.checklist.${i.code}`, { defaultValue: i.code })}
                  {i.detail && <span className="block text-muted-foreground">{i.detail}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {account.status === 'OPEN' && drafts.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label={t('ipBilling.discharge.drafts')}>
          {drafts.map((d) => (
            <li key={d.id}>
              <Link to={`/billing/bills/${d.id}`} className="underline">
                {t(`ipBilling.kind.${d.kind}`, { defaultValue: d.kind })}
              </Link>{' '}
              · {t('ipBilling.net')} <Money paise={d.totals.net} className="font-medium" />
            </li>
          ))}
        </ul>
      )}

      {account.creditOverrideReason && (
        <p className="text-sm">
          {t('ipBilling.discharge.override')} “{account.creditOverrideReason}”
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {account.status === 'OPEN' && desk && (
          <>
            <Button
              variant={drafts.length ? 'outline' : 'default'}
              className="min-h-11"
              disabled={make.isPending}
              onClick={() =>
                make.mutateAsync({ id: account.id, headers: { 'Idempotency-Key': makeKey.current } }).then(
                  () => {
                    makeKey.current = newKey();
                    setPending([]);
                    toast.success(t('ipBilling.discharge.made'));
                    done();
                  },
                  (err: unknown) => {
                    makeKey.current = newKey();
                    fail(err);
                  },
                )
              }
            >
              <FileText aria-hidden />
              {make.isPending
                ? t('common.saving')
                : drafts.length
                  ? t('ipBilling.discharge.remake')
                  : t('ipBilling.discharge.make')}
            </Button>
            <Button className="min-h-11" disabled={drafts.length === 0} onClick={() => setFinalising(true)}>
              <FileCheck2 aria-hidden />
              {t('ipBilling.finalise.open')}
            </Button>
          </>
        )}
        {due && has('billing.collect') && (
          <Button asChild className="min-h-11">
            <Link to={`/billing/bills/${due.id}`}>
              <HandCoins aria-hidden />
              {t('ipBilling.discharge.collect')} <Money paise={due.totals.due} />
            </Link>
          </Button>
        )}
        {account.status === 'FINALISED' && desk && (
          <Button
            className="min-h-11"
            disabled={clear.isPending || !!due}
            onClick={() =>
              clear.mutateAsync({ id: account.id }).then(() => {
                toast.success(t('ipBilling.discharge.cleared'));
                done();
              }, fail)
            }
          >
            <ShieldCheck aria-hidden />
            {t('ipBilling.discharge.clear')}
          </Button>
        )}
        {account.status !== 'OPEN' && desk && account.summary.depositsLeft > 0 && (
          <Button variant="outline" className="min-h-11" onClick={onRefund}>
            <HandCoins aria-hidden />
            {t('ipBilling.refund.open')} <Money paise={account.summary.depositsLeft} />
          </Button>
        )}
        {account.status !== 'OPEN' && has('billing.ip.reopen') && (
          <Button variant="outline" className="min-h-11" onClick={() => setReopening(true)}>
            <LockOpen aria-hidden />
            {t('ipBilling.reopen.open')}
          </Button>
        )}
      </div>
      {account.status === 'SETTLED' && (
        <p className="text-sm font-medium text-emerald-700">{t('ipBilling.discharge.settledNote')}</p>
      )}

      {finalising && (
        <FinaliseDialog
          account={account}
          open
          canOverride={has('billing.credit.approve')}
          onClose={() => setFinalising(false)}
          onPending={(items) => {
            setPending(items);
            toast.error(t('ipBilling.errors.DISCHARGE_CHECKLIST_PENDING'));
          }}
        />
      )}
      <ReasonDialog
        open={reopening}
        onOpenChange={setReopening}
        title={t('ipBilling.reopen.title')}
        description={t('ipBilling.reopen.description')}
        confirmLabel={t('ipBilling.reopen.confirm')}
        minLength={3}
        pending={reopen.isPending}
        onConfirm={(reason) =>
          reopen.mutateAsync({ id: account.id, data: { reason } }).then(() => {
            setReopening(false);
            toast.success(t('ipBilling.reopen.done'));
            done();
          }, fail)
        }
      />
    </section>
  );
}
