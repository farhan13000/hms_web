import { CreditCard, Printer, Watch } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useReactToPrint } from 'react-to-print';
import type { Patient } from '@/api/generated/model';
import { useHospitalName } from '@/app/layout/hospital';
import { Barcode } from '@/components/hms/Barcode';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { ageSex, relativeLine } from './display';

export type PrintLayout = 'card' | 'wristband' | 'a5';

// The paper each layout prints on. react-to-print copies the app's styles into its print frame and adds these.
const PAGE: Record<PrintLayout, string> = {
  card: '@page { size: 80mm auto; margin: 3mm; }',
  wristband: '@page { size: 250mm 25mm; margin: 2mm; }',
  a5: '@page { size: A5; margin: 12mm; }',
};
const ICON = { card: CreditCard, wristband: Watch, a5: Printer } as const;

/**
 * A button that prints the patient's registration card (80 mm thermal), wristband (25 mm strip) or an A5 sheet.
 * The printable part stays hidden on screen. The barcode holds only the UHID (spec: no medical data on the card).
 */
export function PrintPatientButton({
  patient,
  layout,
  variant = 'outline',
}: {
  patient: Patient;
  layout: PrintLayout;
  variant?: 'default' | 'outline';
}) {
  const { t } = useTranslation();
  const contentRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef,
    pageStyle: PAGE[layout],
    documentTitle: `${patient.uhid} ${patient.fullName}`,
  });
  const Icon = ICON[layout];
  return (
    <>
      <Button type="button" variant={variant} className="min-h-11" onClick={() => print()}>
        <Icon aria-hidden />
        {t(`patients.print.${layout}`)}
      </Button>
      <div className="hidden">
        <div ref={contentRef} data-testid={`print-${layout}`}>
          {layout === 'wristband' ? (
            <Wristband patient={patient} />
          ) : (
            <Card patient={patient} large={layout === 'a5'} />
          )}
        </div>
      </div>
    </>
  );
}

function Card({ patient, large }: { patient: Patient; large: boolean }) {
  const { t } = useTranslation();
  const hospital = useHospitalName() ?? t('app.fullName');
  const relative = relativeLine(t, patient);
  const emergency = patient.emergencyContactMobile ?? patient.guardianMobile;
  return (
    <div className={large ? 'space-y-3 text-base text-black' : 'space-y-1 text-[11px] text-black'}>
      <p className={large ? 'text-center text-xl font-bold' : 'text-center text-sm font-bold'}>{hospital}</p>
      <p className="text-center text-xs uppercase tracking-wide">{t('patients.print.cardTitle')}</p>
      <p className={large ? 'text-2xl font-semibold' : 'text-base font-semibold'}>
        {patient.fullName.toUpperCase()}
      </p>
      <p>
        {ageSex(t, patient)}
        {relative ? ` · ${relative}` : ''}
      </p>
      <p className={large ? 'font-mono text-2xl font-bold' : 'font-mono text-lg font-bold'}>{patient.uhid}</p>
      <Barcode value={patient.uhid} height={large ? 60 : 40} width={large ? 2 : 1.3} />
      {emergency && <p>{t('patients.print.emergency', { mobile: emergency })}</p>}
      <p className="text-[10px]">{t('patients.print.registered', { date: formatDate(patient.createdAt) })}</p>
    </div>
  );
}

function Wristband({ patient }: { patient: Patient }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-4 text-[11px] text-black">
      <Barcode value={patient.uhid} height={36} width={1.2} />
      <div>
        <p className="text-sm font-bold">{patient.fullName.toUpperCase()}</p>
        <p>
          {ageSex(t, patient)} · {formatDate(`${patient.dateOfBirth}T00:00:00+05:30`)}
        </p>
        <p className="font-mono font-bold">{patient.uhid}</p>
      </div>
    </div>
  );
}
