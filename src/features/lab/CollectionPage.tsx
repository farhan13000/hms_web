import { useQueryClient } from '@tanstack/react-query';
import { Printer, TestTube, Tag } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'sonner';
import {
  useCollectLabSample,
  useGetLabOrder,
  useLabSampleNotCollected,
  useListLabOrders,
  useMakeLabLabels,
} from '@/api/generated/lab/lab';
import type { LabOrder, LabOrderSummary, LabSample, ListLabOrdersSource } from '@/api/generated/model';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { LabNav, PatientLine, PriorityBadge, TubeChip, TubeLabels } from './components';
import {
  SAMPLE_TONE,
  byPriority,
  invalidateLab,
  labErrorText,
  matches,
  toCollect,
  unlabelled,
} from './utils';

const SOURCES: ListLabOrdersSource[] = ['OPD', 'WALK_IN', 'IPD'];

/** An order still needs the phlebotomist: a test not yet collected. */
const needsCollection = (o: LabOrderSummary) => o.tests.some((t) => t.status === 'ORDERED');

/**
 * /lab/collection (spec W1 counter, W2 ward round): the queue of orders waiting for a sample, STAT first. Scanning
 * an order no. or UHID opens it; the panel shows the tubes in order of draw with their cap colours, prints the
 * labels and records each collection after the patient's wristband / card is scanned.
 */
export function CollectionPage() {
  const { t } = useTranslation();
  const [source, setSource] = useState<ListLabOrdersSource | ''>('');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanState>(null);
  const orders = useListLabOrders(
    { pending: 'true', limit: 200, ...(source ? { source } : {}) },
    { query: { refetchInterval: 30_000 } },
  );
  const queue = byPriority((orders.data ?? []).filter(needsCollection)).filter((o) =>
    matches([o.orderNo, o.patient.fullName, o.patient.uhid, o.bed?.wardName], search),
  );
  const onScan = (code: string) => {
    const c = code.trim().toUpperCase();
    const hit = (orders.data ?? []).find(
      (o) => o.orderNo.toUpperCase() === c || o.patient.uhid.toUpperCase() === c,
    );
    if (hit) {
      setOpenId(hit.id);
      setScan({ tone: 'ok', message: `${hit.orderNo} · ${hit.patient.fullName}` });
    } else setScan({ tone: 'error', message: t('lab.collection.notFound', { code }) });
  };
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.collection.title')} description={t('lab.collection.description')} />
      <LabNav />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label={t('lab.collection.queue')} className="space-y-3">
          <ScanInput label={t('lab.collection.scan')} onScan={onScan} state={scan} autoFocus />
          <div className="flex flex-wrap gap-2">
            <Input
              type="search"
              className="h-11 flex-1"
              aria-label={t('lab.search')}
              placeholder={t('lab.search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <NativeSelect
              aria-label={t('lab.collection.source')}
              className="w-40"
              value={source}
              onChange={(e) => setSource(e.target.value as ListLabOrdersSource | '')}
              emptyLabel={t('lab.collection.allSources')}
              options={SOURCES.map((s) => [s, t(`lab.source.${s}`)])}
            />
          </div>
          {orders.isPending ? (
            <Skeleton className="h-64 w-full" />
          ) : orders.isError ? (
            <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />
          ) : queue.length === 0 ? (
            <EmptyState icon={TestTube} title={t('lab.collection.none')} />
          ) : (
            <ul className="space-y-2">
              {queue.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(o.id)}
                    aria-current={openId === o.id || undefined}
                    className={cn(
                      'block min-h-11 w-full rounded-md border p-2 text-left text-sm hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      openId === o.id && 'border-primary bg-primary/5',
                    )}
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{o.patient.fullName}</span>
                      <PriorityBadge priority={o.priority} />
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {o.orderNo} · {o.patient.uhid} · {t(`lab.source.${o.source}`)}
                      {o.bed ? ` · ${o.bed.wardName} ${o.bed.code}` : ''} · {formatTime(o.createdAt)}
                    </span>
                    <span className="block text-xs">
                      {o.tests
                        .filter((x) => x.status === 'ORDERED')
                        .map((x) => x.code)
                        .join(', ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label={t('lab.collection.panel')}>
          {openId ? (
            <CollectPanel orderId={openId} />
          ) : (
            <EmptyState icon={TestTube} title={t('lab.collection.pick')} />
          )}
        </section>
      </div>
    </div>
  );
}

function CollectPanel({ orderId }: { orderId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const order = useGetLabOrder(orderId);
  const labels = useMakeLabLabels();
  const [collecting, setCollecting] = useState<LabSample | null>(null);
  const [missing, setMissing] = useState<LabSample | null>(null);
  const [printing, setPrinting] = useState<LabSample[]>([]);
  const printRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef: printRef,
    pageStyle: '@page { size: A4; margin: 8mm; }',
    documentTitle: order.data?.orderNo ?? 'labels',
  });
  const notCollected = useLabSampleNotCollected();
  if (order.isPending) return <Skeleton className="h-64 w-full" />;
  if (order.isError) return <ErrorState error={order.error} onRetry={() => void order.refetch()} />;
  const o = order.data;
  const tubes = toCollect(o);
  const pendingTests = unlabelled(o);
  const printNow = (samples: LabSample[]) => {
    setPrinting(samples);
    // let React draw the label sheet before the print dialog copies it
    setTimeout(() => print(), 0);
  };
  const makeLabels = () =>
    labels.mutate(
      { id: o.id },
      {
        onSuccess: (next) => {
          void invalidateLab(queryClient);
          const fresh = toCollect(next);
          toast.success(t('lab.collection.labelsMade', { count: fresh.length }));
          if (fresh.length) printNow(fresh);
        },
        onError: (e) => toast.error(labErrorText(t, e)),
      },
    );
  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <PatientLine patient={o.patient} bed={o.bed} />
          <p className="text-sm text-muted-foreground">
            {o.orderNo} · {o.doctor?.name ?? o.referredBy ?? '-'}
            {o.clinicalInfo ? ` · ${o.clinicalInfo}` : ''}
          </p>
        </div>
        <PriorityBadge priority={o.priority} />
      </div>
      {o.paymentPending && (
        <p
          role="status"
          className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900"
        >
          {t('lab.collection.paymentPendingHint')}
        </p>
      )}
      {pendingTests.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 p-2">
          <p className="text-sm">
            {t('lab.collection.unlabelled', { tests: pendingTests.map((i) => i.test.code).join(', ') })}
          </p>
          <Button className="min-h-11" onClick={makeLabels} disabled={labels.isPending}>
            <Tag aria-hidden />
            {t('lab.collection.makeLabels')}
          </Button>
        </div>
      )}
      {tubes.length > 0 ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">{t('lab.collection.drawOrder')}</h2>
            <Button variant="outline" className="min-h-11" onClick={() => printNow(tubes)}>
              <Printer aria-hidden />
              {t('lab.collection.printLabels')}
            </Button>
          </div>
          <ol className="space-y-2">
            {tubes.map((s, i) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2"
                data-testid={`tube-${s.sampleNo}`}
              >
                <div className="space-y-1">
                  <p className="flex items-center gap-2">
                    <span className="w-5 text-right font-semibold">{i + 1}.</span>
                    <TubeChip container={s.container} sampleNo={s.sampleNo} />
                  </p>
                  <p className="pl-7 text-sm text-muted-foreground">
                    {s.tests.join(', ')}
                    {s.status === 'NOT_COLLECTED' &&
                      ` · ${t('lab.sampleStatus.NOT_COLLECTED')}: ${s.notCollectedReason}`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" className="min-h-11" onClick={() => setMissing(s)}>
                    {t('lab.collection.notCollected')}
                  </Button>
                  <Button className="min-h-11" onClick={() => setCollecting(s)} disabled={o.paymentPending}>
                    {t('lab.collection.collect')}
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : (
        pendingTests.length === 0 && <EmptyState icon={TestTube} title={t('lab.collection.allCollected')} />
      )}
      {o.samples.some((s) => s.status === 'COLLECTED' || s.status === 'RECEIVED') && (
        <ul className="space-y-1 text-sm" aria-label={t('lab.collection.done')}>
          {o.samples
            .filter((s) => s.status === 'COLLECTED' || s.status === 'RECEIVED')
            .map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-2">
                <TubeChip container={s.container} sampleNo={s.sampleNo} />
                <StatusBadge tone={SAMPLE_TONE[s.status]}>{t(`lab.sampleStatus.${s.status}`)}</StatusBadge>
                {s.collectedAt && <span className="text-muted-foreground">{formatTime(s.collectedAt)}</span>}
              </li>
            ))}
        </ul>
      )}
      <div className="hidden">
        <div ref={printRef}>
          <TubeLabels order={o} samples={printing} />
        </div>
      </div>
      <CollectDialog sample={collecting} order={o} onClose={() => setCollecting(null)} />
      <ReasonDialog
        open={!!missing}
        onOpenChange={(v) => !v && setMissing(null)}
        title={t('lab.collection.notCollectedTitle', { sample: missing?.sampleNo ?? '' })}
        description={t('lab.collection.notCollectedHint')}
        confirmLabel={t('lab.collection.notCollected')}
        minLength={3}
        pending={notCollected.isPending}
        onConfirm={(reason) =>
          missing &&
          notCollected.mutate(
            { id: missing.id, data: { reason } },
            {
              onSuccess: () => {
                toast.success(t('lab.collection.notCollectedSaved'));
                void invalidateLab(queryClient);
                setMissing(null);
              },
              onError: (e) => toast.error(labErrorText(t, e)),
            },
          )
        }
      />
    </div>
  );
}

/**
 * Collect one tube: the patient's wristband (IP no.) or card (UHID) is scanned first, so the tube is drawn from the
 * right person (positive identification). The API checks the scan against the order and says PATIENT_MISMATCH.
 */
function CollectDialog({
  sample,
  order,
  onClose,
}: {
  sample: LabSample | null;
  order: LabOrder;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const collect = useCollectLabSample();
  const [patientScan, setPatientScan] = useState('');
  const [site, setSite] = useState('');
  const [error, setError] = useState<string>();
  const close = () => {
    setPatientScan('');
    setSite('');
    setError(undefined);
    onClose();
  };
  return (
    <FormDialog
      open={!!sample}
      onOpenChange={(v) => !v && close()}
      title={t('lab.collection.collectTitle', { sample: sample?.sampleNo ?? '' })}
      description={t('lab.collection.collectHint', {
        name: order.patient.fullName,
        uhid: order.patient.uhid,
      })}
      submitLabel={t('lab.collection.collect')}
      pending={collect.isPending}
      onSubmit={() => {
        if (!sample) return;
        if (!patientScan.trim()) {
          setError(t('lab.collection.scanRequired'));
          return;
        }
        collect.mutate(
          { id: sample.id, data: { patientScan: patientScan.trim(), site: site.trim() || null } },
          {
            onSuccess: () => {
              toast.success(t('lab.collection.collected', { sample: sample.sampleNo }));
              void invalidateLab(queryClient);
              close();
            },
            onError: (e) => setError(labErrorText(t, e)),
          },
        );
      }}
    >
      {sample && <TubeChip container={sample.container} sampleNo={sample.sampleNo} />}
      <FormField
        id={`${id}-scan`}
        label={t('lab.collection.patientScan')}
        hint={t('lab.collection.patientScanHint')}
      >
        <Input
          id={`${id}-scan`}
          className="h-11 font-mono"
          autoFocus
          autoComplete="off"
          value={patientScan}
          aria-invalid={!!error || undefined}
          onChange={(e) => setPatientScan(e.target.value)}
        />
      </FormField>
      <FormField id={`${id}-site`} label={t('lab.collection.site')}>
        <Input
          id={`${id}-site`}
          className="h-11"
          placeholder={t('lab.collection.sitePlaceholder')}
          value={site}
          onChange={(e) => setSite(e.target.value)}
        />
      </FormField>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}
