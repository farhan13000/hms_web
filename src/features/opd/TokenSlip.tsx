import { Printer } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useReactToPrint } from 'react-to-print';
import type { OpdVisitWithPosition } from '@/api/generated/model';
import { useHospitalName } from '@/app/layout/hospital';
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
import { formatDate, formatTime } from '@/lib/format';

/**
 * Shown right after check-in or a walk-in: the token large on screen, and the 80 mm thermal slip (spec W3 note 4).
 * The print button has the focus, so Enter prints: check-in to printed token in a few seconds.
 */
export function TokenSlipDialog({
  visit,
  onClose,
}: {
  visit: OpdVisitWithPosition | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const contentRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef,
    pageStyle: '@page { size: 80mm auto; margin: 3mm; }',
    documentTitle: visit ? `${visit.token} ${visit.patient.uhid}` : 'token',
  });
  return (
    <Dialog open={!!visit} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {visit && (
          <>
            <DialogHeader>
              <DialogTitle>{t('opd.slip.title')}</DialogTitle>
              <DialogDescription>
                {visit.patient.fullName} · {visit.patient.uhid}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 text-center">
              <p className="font-mono text-6xl font-bold tracking-wider" data-testid="slip-token">
                {visit.token}
              </p>
              <p className="text-lg">
                {visit.doctor.name}
                {visit.room ? ` · ${t('opd.room', { room: visit.room })}` : ''}
              </p>
              <p className="text-muted-foreground">
                {visit.position === null
                  ? t('opd.slip.notWaiting')
                  : t('opd.slip.ahead', { count: visit.position - 1 })}
              </p>
              <p className="text-sm text-muted-foreground">
                {t(visit.fee.kind === 'FOLLOW_UP' ? 'opd.fee.followUp' : 'opd.fee.full')}:{' '}
                <Money paise={visit.fee.paise} />
                <br />
                {visit.fee.reason}
              </p>
            </div>
            <DialogFooter>
              <Button variant="outline" className="min-h-11" onClick={onClose}>
                {t('common.done')}
              </Button>
              <Button className="min-h-11" autoFocus onClick={() => print()}>
                <Printer aria-hidden />
                {t('opd.slip.print')}
              </Button>
            </DialogFooter>
            <div className="hidden">
              <div ref={contentRef} data-testid="print-token">
                <Slip visit={visit} />
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Slip({ visit }: { visit: OpdVisitWithPosition }) {
  const { t } = useTranslation();
  const hospital = useHospitalName() ?? t('app.fullName');
  return (
    <div className="space-y-1 text-center text-[11px] text-black">
      <p className="text-sm font-bold">{hospital}</p>
      <p className="uppercase tracking-wide">{t('opd.slip.heading')}</p>
      <p className="font-mono text-5xl font-bold">{visit.token}</p>
      <p className="text-sm font-semibold">{visit.doctor.name}</p>
      <p>{visit.doctor.department.name}</p>
      {visit.room && <p className="text-base font-bold">{t('opd.room', { room: visit.room })}</p>}
      {visit.position !== null && <p>{t('opd.slip.ahead', { count: visit.position - 1 })}</p>}
      <p className="pt-1 text-left">
        {visit.patient.fullName}
        <br />
        <span className="font-mono">{visit.patient.uhid}</span>
      </p>
      <p className="text-left">
        {formatDate(visit.checkedInAt)} {formatTime(visit.checkedInAt)}
      </p>
      <p className="pt-1 text-[10px]">{t('opd.slip.footer')}</p>
    </div>
  );
}
