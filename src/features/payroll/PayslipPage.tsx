import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { getPaySlipPdf, useGetPaySlip } from '@/api/generated/payroll/payroll';
import type { PaySlip, PaySlipLine } from '@/api/generated/model';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { Skeleton } from '@/components/ui/skeleton';
import { Figure, MonthText, PayrollTabs, PdfButton, Status } from './shared';

/** /payroll/payslips/:id: one payslip with its lines and the TDS working (spec W6). */
export function PayslipPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetPaySlip(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('payroll.slip.title', { name: s.employee.name })}
        description={
          <>
            {s.slipNo} · <MonthText month={s.run.month} /> ·{' '}
            <Link className="underline-offset-4 hover:underline" to={`/payroll/runs/${s.run.id}`}>
              {s.run.runNo}
            </Link>
          </>
        }
        actions={s.pdf ? <PdfButton load={() => getPaySlipPdf(s.id)} label={t('payroll.slip.pdf')} /> : <span className="text-sm text-muted-foreground">{t('payroll.slip.pdfAfterApproval')}</span>}
      />
      <PayrollTabs />
      <div className="flex flex-wrap items-center gap-2">
        <Status value={s.credit} />
        {s.hold && <span className="text-sm text-destructive">{t(`payroll.hold.${s.hold}`, { defaultValue: s.hold })}</span>}
      </div>
      <SlipBody slip={s} />
    </div>
  );
}

/** Earnings, deductions, employer contributions and the statutory working (also used by self-service later). */
export function SlipBody({ slip: s }: { slip: PaySlip }) {
  const { t } = useTranslation();
  const of = (kind: PaySlipLine['kind']) => s.lines.filter((l) => l.kind === kind && l.amount !== 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-4">
        <Figure label={t('payroll.run.gross')}>
          <Money paise={s.gross} />
        </Figure>
        <Figure label={t('payroll.run.deductions')}>
          <Money paise={s.deductions} />
        </Figure>
        <Figure label={t('payroll.run.net')}>
          <Money paise={s.net} />
        </Figure>
        <Figure label={t('payroll.run.employerCost')}>
          <Money paise={s.employerCost} />
        </Figure>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Lines title={t('payroll.slip.earnings')} lines={of('EARNING')} total={s.gross} />
        <Lines title={t('payroll.slip.deductionsTitle')} lines={of('DEDUCTION')} total={s.deductions} />
        <Lines title={t('payroll.slip.employer')} lines={of('EMPLOYER')} />
      </div>
      <section className="rounded-md border p-3 text-sm">
        <h2 className="mb-2 font-semibold">{t('payroll.slip.working')}</h2>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
          <Item label={t('payroll.slip.pfWages')}>
            <Money paise={s.pfWages} />
          </Item>
          <Item label={t('payroll.slip.esiWages')}>
            <Money paise={s.esiWages} />
          </Item>
          <Item label={t('payroll.slip.taxable')}>
            <Money paise={s.taxable} />
          </Item>
          <Item label={t('payroll.slip.ncpDays')}>{s.ncpDays}</Item>
          {Object.entries(s.tdsWorking).map(([key, value]) => (
            <Item key={key} label={t(`payroll.tds.${key}`, { defaultValue: key })}>
              {typeof value === 'number' && key !== 'monthsLeft' ? <Money paise={value} /> : String(value)}
            </Item>
          ))}
        </dl>
      </section>
    </div>
  );
}

function Lines({ title, lines, total }: { title: string; lines: PaySlipLine[]; total?: number }) {
  const { t } = useTranslation();
  return (
    <section className="rounded-md border p-3">
      <h2 className="mb-2 font-semibold">{title}</h2>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('payroll.slip.none')}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {lines.map((l) => (
            <li key={`${l.code}-${l.ref ?? ''}`} className="flex justify-between gap-2">
              <span>{l.name}</span>
              <Money paise={l.amount} className="tabular-nums" />
            </li>
          ))}
        </ul>
      )}
      {total !== undefined && (
        <div className="mt-2 flex justify-between border-t pt-2 text-sm font-semibold">
          <span>{t('payroll.slip.total')}</span>
          <Money paise={total} />
        </div>
      )}
    </section>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}
