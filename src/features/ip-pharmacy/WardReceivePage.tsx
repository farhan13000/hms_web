import { PackageOpen } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListIpdWards } from '@/api/generated/ipd/ipd';
import { useListPharmacyIndents } from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatTime } from '@/lib/format';
import { ReceivePanel } from './ReceivePanel';
import { findBag, indentFor, PRIORITY_TONE, WARD_POLL_MS } from './utils';

const WARD_KEY = 'hms.ward';

/**
 * /ward/pharmacy-receive: the nurse scans a bag from the pharmacy (its label barcode is the indent no.), counts what
 * arrived and confirms. Bags on their way to the ward are listed below. The ward is the one chosen on the ward board.
 */
export function WardReceivePage() {
  const { t } = useTranslation();
  const id = useId();
  const [wardId, setWardId] = useState(() => localStorage.getItem(WARD_KEY) ?? '');
  const [bag, setBag] = useState<{ id: string; code: string } | null>(null);
  const [scan, setScan] = useState<ScanState>(null);
  const wards = useListIpdWards({ includeInactive: 'false' }, { query: { retry: false } });
  const list = useListPharmacyIndents(
    { status: 'DISPATCHED', pageSize: 100, ...(wardId ? { wardId } : {}) },
    { query: { refetchInterval: WARD_POLL_MS } },
  );
  const bags = list.data?.items ?? [];
  const open = bags.find((b) => b.id === bag?.id);

  const pickWard = (next: string) => {
    setWardId(next);
    if (next) localStorage.setItem(WARD_KEY, next);
    else localStorage.removeItem(WARD_KEY);
  };
  const onScan = (code: string) => {
    const hit = findBag(bags, code);
    if (hit) {
      setBag({ id: hit.id, code });
      setScan({
        tone: 'ok',
        message: t('ipPharmacy.receive.found', { no: hit.indentNo, for: indentFor(hit) }),
      });
    } else {
      setBag(null);
      setScan({ tone: 'error', message: t('ipPharmacy.receive.notFound') });
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('ipPharmacy.receive.title')} description={t('ipPharmacy.receive.description')} />
      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-full sm:w-72">
          <FieldLabel htmlFor={`${id}-ward`}>{t('ipPharmacy.wardLabel')}</FieldLabel>
          <NativeSelect
            id={`${id}-ward`}
            value={wardId}
            emptyLabel={t('ipPharmacy.allWards')}
            onChange={(e) => pickWard(e.target.value)}
            options={(wards.data?.items ?? []).map((x) => [x.id, `${x.code} · ${x.name}`])}
          />
        </Field>
        <ScanInput
          label={t('ipPharmacy.receive.scanBag')}
          onScan={onScan}
          state={scan}
          autoFocus
          className="w-full max-w-md"
        />
      </div>
      {open && (
        <section aria-label={open.indentNo} className="space-y-2 rounded-lg border-2 border-pharmacy/40 p-4">
          <h2 className="font-semibold">
            <span className="font-mono">{open.indentNo}</span> · {indentFor(open)}
          </h2>
          <ReceivePanel
            indent={open}
            scannedCode={bag!.code}
            onReceived={() => {
              setBag(null);
              setScan(null);
            }}
          />
        </section>
      )}
      <h2 className="font-semibold">{t('ipPharmacy.receive.onTheWay')}</h2>
      {list.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : bags.length === 0 ? (
        <EmptyState icon={PackageOpen} title={t('ipPharmacy.receive.none')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {bags.map((b) => (
            <li key={b.id} className="flex min-h-11 flex-wrap items-center gap-3 px-4 py-2">
              <span className="font-mono font-medium">{b.indentNo}</span>
              <span className="min-w-0 flex-1 text-sm">
                {indentFor(b)} · {t('ipPharmacy.lines', { n: b.lines.length })}
              </span>
              {b.priority !== 'ROUTINE' && (
                <StatusBadge tone={PRIORITY_TONE[b.priority] ?? 'neutral'}>
                  {t(`ipPharmacy.priority.${b.priority}`)}
                </StatusBadge>
              )}
              {b.dispatchedAt && (
                <span className="text-sm text-muted-foreground">
                  {t('ipPharmacy.receive.sentAt', { time: formatTime(b.dispatchedAt) })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
