import { Printer } from 'lucide-react';
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useReactToPrint } from 'react-to-print';
import { useGetBillingInvoice } from '@/api/generated/billing/billing';
import { useGetHospitalProfile } from '@/api/generated/masters-hospital/masters-hospital';
import type { BillingInvoice, HospitalProfile, PharmacySale } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Money } from '@/components/hms/Money';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { expiryText } from '@/features/stock/utils';

export type BillPaper = '80mm' | 'a5';

// The paper each layout prints on; react-to-print copies the app's styles into its print frame and adds these.
const PAGE: Record<BillPaper, string> = {
  '80mm': '@page { size: 80mm auto; margin: 3mm; }',
  a5: '@page { size: A5; margin: 10mm; }',
};

/**
 * Prints the pharmacy bill from the counter: 80 mm thermal roll or A5 sheet. Totals come from the billing invoice
 * (GST worked out of the MRP by the API); each medicine carries its dosage line ("1-0-1 खाने के बाद"). The bill is
 * built from the sale, its invoice and the hospital profile, so a reprint later is the same bill.
 */
export function PrintSaleBillButton({
  sale,
  paper,
  ...props
}: { sale: PharmacySale; paper: BillPaper } & Omit<ComponentProps<typeof Button>, 'onClick'>) {
  const { t } = useTranslation();
  const invoice = useGetBillingInvoice(sale.invoiceId, { query: { staleTime: 10_000 } });
  const hospital = useGetHospitalProfile({ query: { staleTime: 5 * 60_000, retry: false } });
  const contentRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({ contentRef, pageStyle: PAGE[paper], documentTitle: sale.invoiceNo });
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={!invoice.data}
        onClick={() => print()}
        {...props}
      >
        <Printer aria-hidden />
        {t(`pharmacy.bill.print.${paper}`)}
      </Button>
      <div className="hidden">
        <div ref={contentRef} data-testid={`sale-bill-${paper}`}>
          {invoice.data && (
            <SaleBill sale={sale} invoice={invoice.data} hospital={hospital.data} paper={paper} />
          )}
        </div>
      </div>
    </>
  );
}

export function SaleBill({
  sale,
  invoice,
  hospital,
  paper,
}: {
  sale: PharmacySale;
  invoice: BillingInvoice;
  hospital: HospitalProfile | undefined;
  paper: BillPaper;
}) {
  const { t } = useTranslation();
  const small = paper === '80mm';
  const buyer = sale.patient
    ? `${sale.patient.fullName} · ${sale.patient.uhid}`
    : `${sale.customer?.name ?? ''}${sale.customer?.mobile ? ` · ${sale.customer.mobile}` : ''}`;
  const money = (p: number) => <Money paise={p} />;
  return (
    <div className={cn('space-y-2 text-black', small ? 'text-[11px] leading-tight' : 'text-sm')}>
      <header className="text-center">
        <p className={small ? 'text-sm font-bold' : 'text-lg font-bold'}>
          {hospital?.name ?? t('app.fullName')}
        </p>
        {hospital?.address && <p>{hospital.address}</p>}
        {hospital?.gstin && <p>GSTIN {hospital.gstin}</p>}
        {hospital?.phone && <p>{hospital.phone}</p>}
        <p className="mt-1 font-semibold uppercase tracking-wide">{t('pharmacy.bill.title')}</p>
      </header>
      <div className="flex flex-wrap justify-between gap-x-3">
        <span className="font-mono font-semibold">{sale.invoiceNo}</span>
        <span>{formatDateTime(sale.createdAt)}</span>
      </div>
      <p>
        {t('pharmacy.bill.to')}: {buyer}
      </p>
      {sale.prescriber && (
        <p>
          {t('pharmacy.bill.prescriber')}: {sale.prescriber.name}
          {sale.prescriber.regNo ? ` (${sale.prescriber.regNo})` : ''}
          {sale.prescriber.rxRef ? ` · Rx ${sale.prescriber.rxRef}` : ''}
        </p>
      )}
      <table className="w-full border-y border-black">
        <thead>
          <tr className="border-b border-black text-left">
            <th className="py-0.5 pr-1">{t('pharmacy.bill.item')}</th>
            <th className="py-0.5 pr-1 text-right">{t('pharmacy.bill.qty')}</th>
            {!small && <th className="py-0.5 pr-1 text-right">{t('pharmacy.bill.rate')}</th>}
            <th className="py-0.5 text-right">{t('pharmacy.bill.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((l) => (
            <tr key={l.id} className="align-top">
              <td className="py-0.5 pr-1">
                <span className="font-semibold">{l.itemName}</span>
                {l.schedule !== 'NONE' && <span> [{l.schedule}]</span>}
                <span className="block">
                  B:{l.batchNo} · Exp {expiryText(l.expiry)} · MRP {money(l.mrp)}
                  {small && <> · {money(l.rate)}</>}
                </span>
                {l.dosage && <span className="block text-[1.15em] font-bold">{l.dosage}</span>}
              </td>
              <td className="py-0.5 pr-1 text-right">{l.qty}</td>
              {!small && <td className="py-0.5 pr-1 text-right">{money(l.rate)}</td>}
              <td className="py-0.5 text-right">{money(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto w-full max-w-64 space-y-0.5">
        <Row label={t('pharmacy.bill.taxable')} value={money(invoice.totals.taxable)} />
        <Row label={t('pharmacy.bill.gst')} value={money(invoice.totals.gst)} />
        {invoice.totals.roundOff !== 0 && (
          <Row label={t('pharmacy.bill.roundOff')} value={money(invoice.totals.roundOff)} />
        )}
        <Row label={t('pharmacy.bill.net')} value={money(invoice.totals.net)} strong />
        <Row label={t('pharmacy.bill.paid')} value={money(invoice.totals.paid)} />
        {invoice.totals.due > 0 && <Row label={t('pharmacy.bill.due')} value={money(invoice.totals.due)} />}
      </dl>
      <footer className="space-y-0.5 text-center">
        <p>{t('pharmacy.bill.mrpNote')}</p>
        <p>{t('pharmacy.bill.returnNote', { date: formatDate(`${sale.returnableUntil}T00:00:00+05:30`) })}</p>
      </footer>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'text-[1.2em] font-bold')}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
