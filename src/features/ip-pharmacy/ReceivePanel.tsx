import { useQueryClient } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PharmacyIndent } from '@/api/generated/model';
import { useReceivePharmacyIndent } from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { Button } from '@/components/ui/button';
import { QtyInput } from './components';
import { invalidatePharmacyIp, ipErrorText, problemCode, shortPicks } from './utils';

/**
 * The ward's side of a bag: scan the bag label (it must be this bag), count what arrived (everything by default)
 * and confirm. Only the picks that came short are sent; the pharmacy then restocks or writes them off.
 */
export function ReceivePanel({
  indent,
  scannedCode,
  onReceived,
}: {
  indent: PharmacyIndent;
  /** Already scanned on the receive page; else the panel asks for the scan. */
  scannedCode?: string;
  onReceived?: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const receive = useReceivePharmacyIndent();
  const [code, setCode] = useState(scannedCode ?? '');
  const [scan, setScan] = useState<ScanState>(null);
  const picks = indent.lines.flatMap((l) => l.picks.map((p) => ({ line: l, pick: p })));
  const [received, setReceived] = useState<Record<string, number>>(() =>
    Object.fromEntries(picks.map((x) => [x.pick.id, x.pick.qty])),
  );

  const onScan = (value: string) => {
    if (value.trim().toUpperCase() === indent.indentNo.toUpperCase()) {
      setCode(value.trim());
      setScan({ tone: 'ok', message: t('ipPharmacy.receive.bagOk') });
    } else {
      setCode('');
      setScan({ tone: 'error', message: t('ipPharmacy.errors.BAG_MISMATCH') });
    }
  };
  const confirm = () => {
    const short = shortPicks(
      picks.map((x) => ({ id: x.pick.id, qty: x.pick.qty })),
      received,
    );
    receive.mutate(
      { id: indent.id, data: { scannedCode: code, ...(short.length ? { picks: short } : {}) } },
      {
        onSuccess: (r) => {
          toast.success(
            r.status === 'PARTIAL'
              ? t('ipPharmacy.receive.partial', { no: r.indentNo })
              : t('ipPharmacy.receive.done', { no: r.indentNo }),
          );
          void invalidatePharmacyIp(queryClient);
          onReceived?.();
        },
        onError: (err) => {
          if (problemCode(err) === 'BAG_MISMATCH') {
            setCode('');
            setScan({ tone: 'error', message: t('ipPharmacy.errors.BAG_MISMATCH') });
          } else toast.error(ipErrorText(t, err));
        },
      },
    );
  };

  return (
    <div className="space-y-3">
      {!scannedCode && (
        <ScanInput
          label={t('ipPharmacy.receive.scanBag')}
          onScan={onScan}
          state={scan}
          className="max-w-md"
        />
      )}
      <ul className="divide-y rounded-md border">
        {picks.map(({ line, pick }) => (
          <li key={pick.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{line.item.name}</span>
              <span className="block font-mono text-sm text-muted-foreground">
                {pick.batchNo} · {t('ipPharmacy.receive.sent', { n: pick.qty, unit: line.item.unit })}
              </span>
            </span>
            <QtyInput
              label={t('ipPharmacy.receive.arrived', { drug: line.item.name })}
              value={received[pick.id] ?? pick.qty}
              min={0}
              max={pick.qty}
              onChange={(n) => setReceived((r) => ({ ...r, [pick.id]: Math.min(Math.max(n, 0), pick.qty) }))}
            />
          </li>
        ))}
      </ul>
      <Button className="min-h-11" disabled={!code || receive.isPending} onClick={confirm}>
        <PackageCheck aria-hidden />
        {receive.isPending ? t('common.saving') : t('ipPharmacy.receive.button')}
      </Button>
    </div>
  );
}
