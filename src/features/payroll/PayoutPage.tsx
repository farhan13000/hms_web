import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { z } from 'zod';
import { approvePayout, cancelPayout, getPayoutPdf, holdPayout, markPayoutPaid, releasePayout, useGetPayout } from '@/api/generated/payroll/payroll';
import type { PayoutDetail } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { isoDay } from '@/features/hr/utils';
import { cn } from '@/lib/utils';
import { Figure, MonthText, PayrollTabs, PdfButton, SignedMoney, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';

/** /payroll/payouts/:id: one doctor's statement for a month, line by line against the bills (spec W7). */
export function PayoutPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetPayout(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('payroll.payout.title', { no: p.payoutNo, name: p.doctor.name })}
        description={<MonthText month={p.month} />}
        actions={<PdfButton load={() => getPayoutPdf(p.id)} label={t('payroll.payout.statement')} />}
      />
      <PayrollTabs />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Status value={p.status} />
        <span className="text-muted-foreground">
          {t(`payroll.model.${p.contract.model}`)} · {t(`payroll.basis.${p.contract.basis}`)}
          {p.contract.employeeId && ` · ${t('payroll.contracts.employed')}`}
        </span>
        {p.holdReason && <span className="text-destructive">{p.holdReason}</span>}
        {p.cancelReason && <span className="text-muted-foreground">{p.cancelReason}</span>}
        {p.paidOn && (
          <span className="text-muted-foreground">
            {t('payroll.payout.paidOn')} <DateText value={p.paidOn} /> · {t('payroll.payout.utr')} {p.utr}
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Figure label={t('payroll.payouts.gross')}>
          <SignedMoney paise={p.gross} />
        </Figure>
        <Figure label={t('payroll.payouts.tds')}>
          <Money paise={p.tds} />
        </Figure>
        <Figure label={t('payroll.payouts.net')}>
          <SignedMoney paise={p.net} />
        </Figure>
      </div>
      <PayoutActions p={p} />
      <Table aria-label={t('payroll.payout.lines')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('payroll.payout.bill')}</TableHead>
            <TableHead>{t('payroll.payout.description')}</TableHead>
            <TableHead className="text-right">{t('payroll.payout.base')}</TableHead>
            <TableHead className="text-right">{t('payroll.payout.amount')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {p.lines.map((l) => (
            <TableRow key={l.id} className={cn(l.amount < 0 && 'bg-destructive/5')}>
              <TableCell className="font-mono text-xs">{l.invoiceNo ?? (l.kind === 'RETAINER' ? t('payroll.payout.retainer') : '—')}</TableCell>
              <TableCell>{l.description}</TableCell>
              <TableCell className="text-right">
                <Money paise={l.base} />
              </TableCell>
              <TableCell className="text-right font-medium">
                <SignedMoney paise={l.amount} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">{t('payroll.payout.linesHelp')}</p>
    </div>
  );
}

/** Approve (another person, BR-11), hold / release, paid with UTR, cancel. */
function PayoutActions({ p }: { p: PayoutDetail }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const userId = useAuthStore((s) => s.user?.id);
  const { busy, run } = usePayrollAction();
  const [dialog, setDialog] = useState<'hold' | 'cancel' | 'paid' | null>(null);
  const mine = p.preparedBy?.id === userId;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {p.status === 'DRAFT' && has('payroll.payout.approve') && (
        <>
          {mine && <span className="text-sm text-amber-700 dark:text-amber-400">{t('payroll.payout.notYourOwn')}</span>}
          <Button className="min-h-11" disabled={busy || mine} onClick={() => void run(() => approvePayout(p.id), t('payroll.payout.approved'))}>
            {t('payroll.payout.approve')}
          </Button>
        </>
      )}
      {['DRAFT', 'APPROVED'].includes(p.status) && (
        <Can permission="payroll.payout">
          <Button variant="outline" className="min-h-11" onClick={() => setDialog('hold')}>
            {t('payroll.payout.hold')}
          </Button>
        </Can>
      )}
      {p.status === 'HOLD' && (
        <Can permission="payroll.payout">
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => releasePayout(p.id), t('payroll.payout.released'))}>
            {t('payroll.payout.release')}
          </Button>
        </Can>
      )}
      {p.status === 'APPROVED' && !p.contract.employeeId && (
        <Can permission="payroll.bank">
          <Button className="min-h-11" onClick={() => setDialog('paid')}>
            {t('payroll.payout.markPaid')}
          </Button>
        </Can>
      )}
      {['DRAFT', 'HOLD'].includes(p.status) && (
        <Can permission="payroll.payout">
          <Button variant="ghost" className="min-h-11" onClick={() => setDialog('cancel')}>
            {t('payroll.payout.cancel')}
          </Button>
        </Can>
      )}
      <ReasonDialog
        open={dialog === 'hold' || dialog === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog === 'hold' ? t('payroll.payout.holdTitle') : t('payroll.payout.cancelTitle')}
        confirmLabel={dialog === 'hold' ? t('payroll.payout.hold') : t('payroll.payout.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) =>
          void run(
            () => (dialog === 'hold' ? holdPayout(p.id, { reason }) : cancelPayout(p.id, { reason })),
            dialog === 'hold' ? t('payroll.payout.held') : t('payroll.payout.cancelled'),
          ).then((r) => r && setDialog(null))
        }
      />
      {dialog === 'paid' && <PaidDialog id={p.id} onClose={() => setDialog(null)} />}
    </div>
  );
}

const paidSchema = z.object({
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.required'),
  utr: z.string().trim().min(1, 'validation.required').max(40),
});

/** Paid outside payroll (a consultant): the bank date and UTR of the transfer. */
function PaidDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = usePayrollAction();
  const form = useForm<z.input<typeof paidSchema>, unknown, z.output<typeof paidSchema>>({
    resolver: zodResolver(paidSchema),
    defaultValues: { paidOn: isoDay(new Date()), utr: '' },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    const r = await run(() => markPayoutPaid(id, v), t('payroll.payout.paidDone'));
    if (r) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form className="space-y-3" noValidate onSubmit={(e) => void submit(e)}>
          <DialogHeader>
            <DialogTitle>{t('payroll.payout.markPaid')}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="pp-on" label={t('payroll.payout.paidOn')} error={errors.paidOn}>
              <Input id="pp-on" type="date" className="h-11" aria-invalid={!!errors.paidOn} {...form.register('paidOn')} />
            </FormField>
            <FormField id="pp-utr" label={t('payroll.payout.utr')} error={errors.utr}>
              <Input id="pp-utr" className="h-11 font-mono" autoFocus aria-invalid={!!errors.utr} {...form.register('utr')} />
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={form.formState.isSubmitting}>
              {t('payroll.common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
