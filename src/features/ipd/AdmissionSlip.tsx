import { Printer } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useReactToPrint } from 'react-to-print';
import type { IpdAdmissionDetail } from '@/api/generated/model';
import { useHospitalName } from '@/app/layout/hospital';
import { Barcode } from '@/components/hms/Barcode';
import { Money } from '@/components/hms/Money';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatDate, formatDateTime } from '@/lib/format';

/**
 * After Admit: the IP number large, then print the admission slip (A5) and the wristband (barcode of the IP number,
 * scanned at the bedside later). The slip shows the estimate and the deposit to pay at billing.
 */
export function AdmittedDialog({
  admission,
  onClose,
}: {
  admission: IpdAdmissionDetail | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const slipRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const printSlip = useReactToPrint({
    contentRef: slipRef,
    pageStyle: '@page { size: A5; margin: 10mm; }',
    documentTitle: admission ? `${admission.ipNo} admission` : 'admission',
  });
  const printBand = useReactToPrint({
    contentRef: bandRef,
    pageStyle: '@page { size: 250mm 25mm; margin: 2mm; }',
    documentTitle: admission ? `${admission.ipNo} wristband` : 'wristband',
  });
  return (
    <Dialog open={!!admission} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {admission && (
          <>
            <DialogHeader>
              <DialogTitle>{t('ipd.slip.title')}</DialogTitle>
              <DialogDescription>
                {admission.patient.fullName} · {admission.patient.uhid}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1 text-center">
              <p className="font-mono text-3xl font-bold" data-testid="admitted-ipno">
                {admission.ipNo}
              </p>
              <p className="text-lg">
                {t('ipd.slip.bed', { bed: admission.bed?.code ?? '—', ward: admission.bed?.ward.name ?? '' })}
              </p>
            </div>
            <DialogFooter className="flex-wrap gap-2">
              <Button asChild variant="outline" className="min-h-11">
                <Link to={`/ipd/admissions/${admission.id}`}>{t('ipd.slip.open')}</Link>
              </Button>
              <Button variant="outline" className="min-h-11" onClick={() => printBand()}>
                <Printer aria-hidden />
                {t('ipd.slip.printBand')}
              </Button>
              <Button className="min-h-11" autoFocus onClick={() => printSlip()}>
                <Printer aria-hidden />
                {t('ipd.slip.printSlip')}
              </Button>
            </DialogFooter>
            <div className="hidden">
              <div ref={slipRef} data-testid="print-slip">
                <Slip a={admission} />
              </div>
              <div ref={bandRef} data-testid="print-band">
                <Wristband a={admission} />
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Slip({ a }: { a: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  const hospital = useHospitalName() ?? t('app.fullName');
  const row = (label: string, value: React.ReactNode) => (
    <tr>
      <td className="py-0.5 pr-3 align-top text-gray-600">{label}</td>
      <td className="py-0.5 font-medium">{value}</td>
    </tr>
  );
  return (
    <div className="space-y-3 text-[12px] text-black">
      <div className="text-center">
        <p className="text-base font-bold">{hospital}</p>
        <p className="tracking-wide uppercase">{t('ipd.slip.heading')}</p>
      </div>
      <div className="flex items-center justify-between">
        <p className="font-mono text-lg font-bold">{a.ipNo}</p>
        <Barcode value={a.ipNo} height={32} />
      </div>
      <table className="w-full">
        <tbody>
          {row(t('ipd.slip.patient'), `${a.patient.fullName} (${a.patient.uhid})`)}
          {row(
            t('ipd.slip.ageSex'),
            t('ipd.ageSex', { age: a.patient.ageYears ?? '—', sex: t(`patients.genderShort.${a.patient.gender}`) }),
          )}
          {row(t('ipd.slip.admittedAt'), formatDateTime(a.admittedAt))}
          {row(t('ipd.slip.bedWard'), a.bed ? `${a.bed.code} · ${a.bed.ward.code} ${a.bed.ward.name}` : '—')}
          {row(t('ipd.slip.doctor'), `${a.doctor.name} · ${a.department.name}`)}
          {row(t('ipd.slip.payer'), `${t(`ipd.payer.${a.payer}`)}${a.preauthRef ? ` · ${a.preauthRef}` : ''}`)}
          {a.provisionalDiagnosis && row(t('ipd.slip.diagnosis'), a.provisionalDiagnosis)}
          {a.expectedDischargeDate && row(t('ipd.slip.edd'), formatDate(a.expectedDischargeDate))}
          {a.estimate != null && row(t('ipd.slip.estimate'), <Money paise={a.estimate} />)}
          {a.deposit != null && row(t('ipd.slip.deposit'), <Money paise={a.deposit} />)}
          {a.mlc && row(t('ipd.slip.mlc'), 'MLC')}
        </tbody>
      </table>
      <p className="text-[11px]">{t('ipd.slip.depositNote')}</p>
      <div className="flex justify-between pt-8 text-[11px]">
        <span>{t('ipd.slip.signPatient')}</span>
        <span>{t('ipd.slip.signStaff', { name: a.admittedBy.name })}</span>
      </div>
    </div>
  );
}

function Wristband({ a }: { a: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 text-[10px] leading-tight text-black">
      <Barcode value={a.ipNo} height={36} width={1.2} />
      <div>
        <p className="text-[12px] font-bold">{a.patient.fullName}</p>
        <p>
          {a.patient.uhid} · {a.ipNo}
        </p>
        <p>
          {t('ipd.ageSex', { age: a.patient.ageYears ?? '—', sex: t(`patients.genderShort.${a.patient.gender}`) })} ·{' '}
          {formatDate(a.admittedAt)} · {a.doctor.name}
          {a.mlc && <span className="font-bold"> · MLC</span>}
        </p>
      </div>
    </div>
  );
}
