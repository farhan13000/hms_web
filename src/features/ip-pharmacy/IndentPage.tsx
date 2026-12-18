import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CheckCircle2, PackageCheck, Printer, ScanLine, Truck } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'sonner';
import { useGetHospitalProfile } from '@/api/generated/masters-hospital/masters-hospital';
import type { PharmacyIndent } from '@/api/generated/model';
import {
  useCancelPharmacyIndent,
  useCheckPharmacyIndent,
  useDispatchPharmacyIndent,
  useGetPharmacyIndent,
  usePickPharmacyIndent,
  useResolvePharmacyIndentPick,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FormDialog, IndentLabels, WitnessFields, type WitnessValue } from './components';
import { ReceivePanel } from './ReceivePanel';
import {
  canCancel,
  INDENT_TONE,
  indentFor,
  indentNeedsWitness,
  invalidatePharmacyIp,
  ipErrorText,
  PRIORITY_TONE,
  problemCode,
  scanMatchesPick,
  unresolvedShort,
  type IndentPick,
} from './utils';

/**
 * /pharmacy/indents/:id: one issue, indent or transfer from raise to receipt. The pharmacist picks (FEFO), checks
 * by scanning every picked batch (high-alert drugs by a second pharmacist), prints the bag and drug labels and
 * dispatches (Schedule X / NDPS with a witness). The ward receives by scanning the bag; short picks are restocked or
 * written off here.
 */
export function IndentPage() {
  const { id = '' } = useParams();
  const query = useGetPharmacyIndent(id);
  return query.isPending ? (
    <Skeleton className="h-96 w-full" />
  ) : query.isError ? (
    <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  ) : (
    <IndentView indent={query.data} key={query.data.id} />
  );
}

function IndentView({ indent }: { indent: PharmacyIndent }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const hospital = useGetHospitalProfile({ query: { staleTime: 5 * 60_000, retry: false } });
  const labelsRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef: labelsRef,
    pageStyle: '@page { size: A4; margin: 8mm; }',
    documentTitle: indent.indentNo,
  });
  const [scanned, setScanned] = useState<Set<string>>(new Set());
  const [scan, setScan] = useState<ScanState>(null);
  const [dispatching, setDispatching] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [resolving, setResolving] = useState<{ pick: IndentPick; resolution: 'RESTOCKED' | 'LOST' } | null>(
    null,
  );
  const pick = usePickPharmacyIndent();
  const check = useCheckPharmacyIndent();
  const cancel = useCancelPharmacyIndent();
  const resolve = useResolvePharmacyIndentPick();
  const dispense = has('pharmacy.ip.dispense');
  const picks = indent.lines.flatMap((l) => l.picks.map((p) => ({ line: l, pick: p })));
  const allScanned = picks.length > 0 && picks.every((x) => scanned.has(x.pick.id));
  const short = unresolvedShort(indent);

  const done = (message: string) => {
    toast.success(message);
    void invalidatePharmacyIp(queryClient);
  };
  const fail = (err: unknown) => toast.error(ipErrorText(t, err));

  const onScan = (code: string) => {
    const hit = picks.find((x) => !scanned.has(x.pick.id) && scanMatchesPick(code, x.pick, x.line.item));
    if (!hit) {
      const again = picks.some((x) => scanMatchesPick(code, x.pick, x.line.item));
      setScan({
        tone: 'error',
        message: again ? t('ipPharmacy.check.already') : t('ipPharmacy.check.noMatch'),
      });
      return;
    }
    setScanned((s) => new Set(s).add(hit.pick.id));
    setScan({
      tone: 'ok',
      message: t('ipPharmacy.check.ok', { drug: hit.line.item.name, batch: hit.pick.batchNo }),
    });
  };

  return (
    <div className="space-y-4">
      <Link
        to="/pharmacy/indents"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('ipPharmacy.indents.back')}
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{indent.indentNo}</span>
            <StatusBadge tone={indent.discrepancy ? 'danger' : (INDENT_TONE[indent.status] ?? 'neutral')}>
              {indent.discrepancy ? t('ipPharmacy.discrepancy') : t(`ipPharmacy.status.${indent.status}`)}
            </StatusBadge>
            {indent.priority !== 'ROUTINE' && (
              <StatusBadge tone={PRIORITY_TONE[indent.priority] ?? 'neutral'}>
                {t(`ipPharmacy.priority.${indent.priority}`)}
              </StatusBadge>
            )}
          </span>
        }
        description={`${t(`ipPharmacy.type.${indent.type}`)} · ${indentFor(indent)} · ${t(
          'ipPharmacy.indents.from',
          {
            store: indent.fromStore.name,
          },
        )}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {picks.length > 0 && indent.status !== 'CANCELLED' && (
              <Button variant="outline" className="min-h-11" onClick={() => print()}>
                <Printer aria-hidden />
                {t('ipPharmacy.labels.print')}
              </Button>
            )}
            {canCancel(indent) && (has('pharmacy.ip.dispense') || has('pharmacy.indent.create')) && (
              <Button variant="outline" className="min-h-11" onClick={() => setCancelling(true)}>
                <Ban aria-hidden />
                {t('ipPharmacy.cancel.button')}
              </Button>
            )}
          </div>
        }
      />
      {indent.patient && indent.admission && (
        <Link
          to={`/pharmacy/ip/admissions/${indent.admission.id}`}
          className="inline-flex min-h-11 items-center text-sm text-pharmacy underline"
        >
          {t('ipPharmacy.indents.patientOrders')}
        </Link>
      )}

      <section aria-label={t('ipPharmacy.indents.lines')} className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              {(['drug', 'qty', 'batch', 'expiry', 'picked', 'received', 'checked'] as const).map((c) => (
                <th key={c} className="px-3 py-2 font-medium">
                  {t(`ipPharmacy.cols.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {indent.lines.map((l) =>
              (l.picks.length ? l.picks : [null]).map((p, i) => (
                <tr key={p?.id ?? l.id} className={cn(p && scanned.has(p.id) && 'bg-emerald-50')}>
                  <td className="px-3 py-2">
                    {i === 0 && (
                      <>
                        <span className="font-medium">{l.item.name}</span>
                        {l.item.schedule !== 'NONE' && (
                          <span className="ml-2 text-xs font-semibold text-red-700">
                            {t(`stock.schedule.${l.item.schedule}`)}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{i === 0 ? `${l.qty} ${l.item.unit}` : ''}</td>
                  <td className="px-3 py-2 font-mono">{p?.batchNo ?? '—'}</td>
                  <td className="px-3 py-2">{p ? formatDate(p.expiry) : ''}</td>
                  <td className="px-3 py-2 tabular-nums">{p?.qty ?? ''}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {p?.receivedQty ?? ''}
                    {p?.resolution && (
                      <span className="ml-1 text-xs">({t(`ipPharmacy.resolution.${p.resolution}`)})</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {p && scanned.has(p.id) && (
                      <CheckCircle2
                        className="size-5 text-emerald-700"
                        aria-label={t('ipPharmacy.check.scanned')}
                      />
                    )}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </section>

      {/* the next step, for those who may do it */}
      {indent.status === 'RAISED' && dispense && (
        <Step title={t('ipPharmacy.steps.pick')} hint={t('ipPharmacy.pick.hint')}>
          <Button
            className="min-h-11"
            disabled={pick.isPending}
            onClick={() =>
              pick.mutate(
                { id: indent.id, data: {} },
                { onSuccess: () => done(t('ipPharmacy.pick.done')), onError: fail },
              )
            }
          >
            <PackageCheck aria-hidden />
            {pick.isPending ? t('common.saving') : t('ipPharmacy.pick.button')}
          </Button>
        </Step>
      )}
      {indent.status === 'PICKED' && dispense && (
        <Step title={t('ipPharmacy.steps.check')} hint={t('ipPharmacy.check.hint')}>
          <ScanInput
            label={t('ipPharmacy.check.scan')}
            onScan={onScan}
            state={scan}
            autoFocus
            className="max-w-md"
          />
          <p className="text-sm">
            {t('ipPharmacy.check.progress', { done: scanned.size, total: picks.length })}
          </p>
          <Button
            className="min-h-11"
            disabled={!allScanned || check.isPending}
            onClick={() =>
              check.mutate(
                { id: indent.id },
                {
                  onSuccess: () => done(t('ipPharmacy.check.done')),
                  onError: (err) =>
                    problemCode(err) === 'SAME_PERSON'
                      ? toast.error(t('ipPharmacy.errors.SAME_PERSON'))
                      : fail(err),
                },
              )
            }
          >
            <ScanLine aria-hidden />
            {check.isPending ? t('common.saving') : t('ipPharmacy.check.button')}
          </Button>
        </Step>
      )}
      {indent.status === 'CHECKED' && dispense && (
        <Step title={t('ipPharmacy.steps.dispatch')} hint={t('ipPharmacy.dispatch.hint')}>
          <Button className="min-h-11" onClick={() => setDispatching(true)}>
            <Truck aria-hidden />
            {t('ipPharmacy.dispatch.button')}
          </Button>
        </Step>
      )}
      {indent.status === 'DISPATCHED' && has('pharmacy.indent.receive') && (
        <Step title={t('ipPharmacy.steps.receive')} hint={t('ipPharmacy.receive.hint')}>
          <ReceivePanel indent={indent} />
        </Step>
      )}
      {short.length > 0 && dispense && (
        <Step title={t('ipPharmacy.steps.resolve')} hint={t('ipPharmacy.resolve.hint')}>
          <ul className="space-y-2">
            {short.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono">{p.batchNo}</span>
                <span>{t('ipPharmacy.resolve.missing', { n: p.qty - (p.receivedQty ?? 0) })}</span>
                <Button
                  variant="outline"
                  className="min-h-11"
                  onClick={() => setResolving({ pick: p, resolution: 'RESTOCKED' })}
                >
                  {t('ipPharmacy.resolution.RESTOCKED')}
                </Button>
                <Button
                  variant="outline"
                  className="min-h-11"
                  onClick={() => setResolving({ pick: p, resolution: 'LOST' })}
                >
                  {t('ipPharmacy.resolution.LOST')}
                </Button>
              </li>
            ))}
          </ul>
        </Step>
      )}

      <section aria-label={t('ipPharmacy.indents.history')} className="rounded-lg border p-4 text-sm">
        <h2 className="mb-2 font-semibold">{t('ipPharmacy.indents.history')}</h2>
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {(
            [
              ['raised', indent.raisedBy, indent.raisedAt],
              ['picked', indent.pickedBy, indent.pickedAt],
              ['checked', indent.checkedBy, indent.checkedAt],
              ['dispatched', indent.dispatchedBy, indent.dispatchedAt],
              ['witness', indent.witness, null],
              ['received', indent.receivedBy, indent.receivedAt],
            ] as const
          )
            .filter(([, who]) => who)
            .map(([k, who, at]) => (
              <div key={k} className="flex gap-2">
                <dt className="text-muted-foreground">{t(`ipPharmacy.history.${k}`)}</dt>
                <dd>
                  {who!.name}
                  {at && ` · ${formatDateTime(at)}`}
                </dd>
              </div>
            ))}
        </dl>
        {indent.note && <p className="mt-2">{indent.note}</p>}
        {indent.cancelReason && (
          <p className="mt-2 text-red-800">
            {t('ipPharmacy.cancel.reason', { reason: indent.cancelReason })}
          </p>
        )}
      </section>

      <div className="hidden">
        <div ref={labelsRef}>
          <IndentLabels indent={indent} hospital={hospital.data?.name} />
        </div>
      </div>
      {dispatching && <DispatchDialog indent={indent} onClose={() => setDispatching(false)} />}
      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('ipPharmacy.cancel.title', { no: indent.indentNo })}
        confirmLabel={t('ipPharmacy.cancel.button')}
        minLength={3}
        pending={cancel.isPending}
        onConfirm={(reason) =>
          cancel.mutate(
            { id: indent.id, data: { reason } },
            {
              onSuccess: () => {
                setCancelling(false);
                done(t('ipPharmacy.cancel.done'));
              },
              onError: fail,
            },
          )
        }
      />
      <ReasonDialog
        open={!!resolving}
        onOpenChange={(open) => !open && setResolving(null)}
        title={resolving ? t(`ipPharmacy.resolve.title.${resolving.resolution}`) : ''}
        confirmLabel={resolving ? t(`ipPharmacy.resolution.${resolving.resolution}`) : ''}
        minLength={3}
        pending={resolve.isPending}
        onConfirm={(reason) =>
          resolving &&
          resolve.mutate(
            { id: indent.id, data: { pickId: resolving.pick.id, resolution: resolving.resolution, reason } },
            {
              onSuccess: () => {
                setResolving(null);
                done(t('ipPharmacy.resolve.done'));
              },
              onError: fail,
            },
          )
        }
      />
    </div>
  );
}

function Step({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-lg border-2 border-pharmacy/40 p-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}

function DispatchDialog({ indent, onClose }: { indent: PharmacyIndent; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const dispatch = useDispatchPharmacyIndent();
  const [needWitness, setNeedWitness] = useState(indentNeedsWitness(indent));
  const [witness, setWitness] = useState<WitnessValue>({ username: '', password: '' });
  const [error, setError] = useState<string>();
  const submit = () => {
    if (needWitness && (!witness.username.trim() || !witness.password)) {
      setError(t('ipPharmacy.witness.required'));
      return;
    }
    dispatch.mutate(
      {
        id: indent.id,
        data: needWitness ? { witness: { ...witness, username: witness.username.trim() } } : {},
      },
      {
        onSuccess: () => {
          toast.success(t('ipPharmacy.dispatch.done', { no: indent.indentNo }));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (err) => {
          const code = problemCode(err);
          if (code === 'WITNESS_REQUIRED') {
            setNeedWitness(true);
            setError(t('ipPharmacy.witness.required'));
          } else if (code === 'WITNESS_INVALID' || code === 'SAME_PERSON') {
            setError(ipErrorText(t, err));
          } else toast.error(ipErrorText(t, err));
        },
      },
    );
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.dispatch.title', { no: indent.indentNo })}
      description={t('ipPharmacy.dispatch.description', { to: indentFor(indent) })}
      submitLabel={t('ipPharmacy.dispatch.button')}
      pending={dispatch.isPending}
      onSubmit={submit}
    >
      {needWitness ? (
        <WitnessFields value={witness} onChange={setWitness} error={error} />
      ) : (
        <p className="text-sm">{t('ipPharmacy.dispatch.confirm')}</p>
      )}
    </FormDialog>
  );
}
