import { Printer } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getBillingInvoicePdf, getBillingReceiptPdf } from '@/api/generated/billing/billing';
import { Button } from '@/components/ui/button';
import { printPdf } from './utils';

/**
 * Prints a PDF the API made (receipt on the paper set in billing.receiptPaperSize, bill on A4). The API owns the
 * layout so a reprint is always the same document.
 */
export function PrintPdfButton({
  load,
  title,
  label,
  ...props
}: {
  load: () => Promise<Blob>;
  title: string;
  label: string;
} & Omit<ComponentProps<typeof Button>, 'onClick'>) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-11"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        load()
          .then((pdf) => printPdf(pdf, title))
          .catch(() => toast.error(t('billing.print.failed')))
          .finally(() => setBusy(false));
      }}
      {...props}
    >
      <Printer aria-hidden />
      {busy ? t('common.loading') : label}
    </Button>
  );
}

export function PrintReceiptButton({
  payment,
  ...props
}: { payment: { id: string; receiptNo: string } } & Omit<ComponentProps<typeof Button>, 'onClick'>) {
  const { t } = useTranslation();
  return (
    <PrintPdfButton
      load={() => getBillingReceiptPdf(payment.id)}
      title={payment.receiptNo}
      label={t('billing.print.receipt', { no: payment.receiptNo })}
      {...props}
    />
  );
}

export function PrintBillButton({
  invoice,
  ...props
}: { invoice: { id: string; invoiceNo: string | null } } & Omit<ComponentProps<typeof Button>, 'onClick'>) {
  const { t } = useTranslation();
  return (
    <PrintPdfButton
      load={() => getBillingInvoicePdf(invoice.id)}
      title={invoice.invoiceNo ?? invoice.id}
      label={t('billing.print.bill')}
      {...props}
    />
  );
}
