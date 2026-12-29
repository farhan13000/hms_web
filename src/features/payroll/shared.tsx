import { FileDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { Money } from '@/components/hms/Money';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { usePayrollAction } from './usePayrollAction';
import { monthText, openPdf, payrollTone } from './utils';

export { ListShell, NativeSelect, Pager } from '@/features/materials/shared';
export { EmployeePicker, SelectField } from '@/features/hr/shared';

const TABS: { path: string; key: string; end?: boolean }[] = [
  { path: '/payroll', key: 'runs', end: true },
  { path: '/payroll/salaries', key: 'salaries' },
  { path: '/payroll/structure', key: 'structure' },
  { path: '/payroll/adjustments', key: 'adjustments' },
  { path: '/payroll/statutory', key: 'statutory' },
  { path: '/payroll/payouts', key: 'payouts' },
];

/** The payroll screens as one row of tabs (every payroll screen needs payroll.view, checked by the route). */
export function PayrollTabs() {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('payroll.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
      {TABS.map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          end={tab.end}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {t(`payroll.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}

/** Status in a coloured pill, the words from payroll.status.*. */
export function Status({ value }: { value: string }) {
  const { t } = useTranslation();
  return <StatusBadge tone={payrollTone(value)}>{t(`payroll.status.${value}`, { defaultValue: value })}</StatusBadge>;
}

/** "January 2027" for a YYYY-MM. */
export function MonthText({ month }: { month: string }) {
  const { i18n } = useTranslation();
  return <>{monthText(month, i18n.language)}</>;
}

/** Money that goes red when negative (a refund or a recovery). */
export function SignedMoney({ paise }: { paise: number }) {
  return <Money paise={paise} className={cn('tabular-nums', paise < 0 && 'text-destructive')} />;
}

/** A label above a big number. */
export function Figure({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{children}</div>
    </div>
  );
}

/** Fetches a PDF with the sign-in and opens it in a new tab (the PDF routes need the token, not a plain link). */
export function PdfButton({ load, label, variant = 'outline' }: { load: () => Promise<Blob>; label: ReactNode; variant?: 'outline' | 'default' }) {
  const { busy, run } = usePayrollAction();
  const [opening, setOpening] = useState(false);
  return (
    <Button
      variant={variant}
      className="min-h-11"
      disabled={busy || opening}
      onClick={() => {
        setOpening(true);
        void run(load).then((pdf) => {
          setOpening(false);
          if (pdf) openPdf(pdf);
        });
      }}
    >
      <FileDown aria-hidden />
      {label}
    </Button>
  );
}

/** A signed file link from the API (valid 10 minutes, fresh on every load of the screen). */
export function FileLink({ file, label }: { file: { url: string; name: string } | null; label?: ReactNode }) {
  if (!file) return <span className="text-muted-foreground">—</span>;
  return (
    <a className="inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline" href={file.url} download={file.name} target="_blank" rel="noreferrer">
      <FileDown className="size-4" aria-hidden />
      {label ?? file.name}
    </a>
  );
}
