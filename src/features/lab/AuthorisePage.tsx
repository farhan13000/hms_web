import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, FileSignature, Phone } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  useAuthoriseLabResults,
  useLabAuthoriseQueue,
  useLabCumulative,
  useSendBackLabResult,
} from '@/api/generated/lab/lab';
import type { LabAuthoriseRow, LabWorklistDepartment } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  CriticalBanner,
  CriticalCallDialog,
  ESignDialog,
  FlagBadge,
  LabNav,
  PatientLine,
  PriorityBadge,
} from './components';
import {
  DEPARTMENTS,
  errorCode,
  invalidateLab,
  labErrorText,
  referenceText,
  resultOf,
  signable,
} from './utils';

type CallFor = { id: string; test: string; display: string; unit: string | null; enteredAt: string };

/**
 * /lab/authorise (spec W5): verified results waiting for the pathologist, critical first, then abnormal, then
 * normal. Ticked results are signed together with the pathologist's password; a critical result can be signed only
 * after the call to the doctor is logged (the API refuses with CRITICAL_CALL_MISSING and the call dialog opens).
 */
export function AuthorisePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canLog = usePermission('lab.critical.log');
  const [department, setDepartment] = useState<LabWorklistDepartment | ''>('');
  const queue = useLabAuthoriseQueue(department ? { department } : {}, {
    query: { refetchInterval: 30_000 },
  });
  const authorise = useAuthoriseLabResults();
  const sendBack = useSendBackLabResult();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string>();
  const [calling, setCalling] = useState<CallFor | null>(null);
  const [back, setBack] = useState<{ id: string; test: string } | null>(null);
  const rows = queue.data ?? [];
  const toggle = (ids: string[], on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  const sign = (password: string) =>
    authorise.mutate(
      { data: { resultIds: [...picked], password } },
      {
        onSuccess: (r) => {
          toast.success(t('lab.authorise.done', { count: r.reports.length }));
          setPicked(new Set());
          setSigning(false);
          setSignError(undefined);
          void invalidateLab(queryClient);
        },
        onError: (e) => {
          if (errorCode(e) === 'CRITICAL_CALL_MISSING') {
            setSigning(false);
            toast.error(labErrorText(t, e));
            const first = rows.flatMap((row) => signable(row).needCall)[0];
            if (first && canLog) setCalling(callFor(first.item.test.name, first.result!));
            void invalidateLab(queryClient);
          } else setSignError(labErrorText(t, e));
        },
      },
    );
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.authorise.title')} description={t('lab.authorise.description')} />
      <LabNav />
      <CriticalBanner />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <NativeSelect
          aria-label={t('lab.department.label')}
          className="w-56"
          value={department}
          onChange={(e) => setDepartment(e.target.value as LabWorklistDepartment | '')}
          emptyLabel={t('lab.department.all')}
          options={DEPARTMENTS.map((d) => [d, t(`lab.department.${d}`)])}
        />
        <Button
          className="min-h-11"
          disabled={!picked.size}
          onClick={() => {
            setSignError(undefined);
            setSigning(true);
          }}
        >
          <FileSignature aria-hidden />
          {t('lab.authorise.sign', { count: picked.size })}
        </Button>
      </div>
      {queue.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : queue.isError ? (
        <ErrorState error={queue.error} onRetry={() => void queue.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState icon={FileSignature} title={t('lab.authorise.none')} />
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <OrderCard
              key={row.orderId}
              row={row}
              picked={picked}
              onToggle={toggle}
              onCall={canLog ? setCalling : undefined}
              onSendBack={setBack}
            />
          ))}
        </div>
      )}
      <ESignDialog
        open={signing}
        onOpenChange={setSigning}
        title={t('lab.authorise.signTitle', { count: picked.size })}
        description={t('lab.authorise.signHint')}
        submitLabel={t('lab.authorise.signSubmit')}
        pending={authorise.isPending}
        error={signError}
        onSign={sign}
      />
      <CriticalCallDialog open={!!calling} onOpenChange={(v) => !v && setCalling(null)} result={calling} />
      <ReasonDialog
        open={!!back}
        onOpenChange={(v) => !v && setBack(null)}
        title={t('lab.bench.sendBackTitle', { test: back?.test ?? '' })}
        confirmLabel={t('lab.bench.sendBack')}
        minLength={3}
        pending={sendBack.isPending}
        onConfirm={(reason) =>
          back &&
          sendBack.mutate(
            { id: back.id, data: { reason } },
            {
              onSuccess: () => {
                toast.success(t('lab.bench.sentBack'));
                toggle([back.id], false);
                setBack(null);
                void invalidateLab(queryClient);
              },
              onError: (e) => toast.error(labErrorText(t, e)),
            },
          )
        }
      />
    </div>
  );
}

const callFor = (
  test: string,
  r: { id: string; display: string; unit: string | null; enteredAt: string },
): CallFor => ({ id: r.id, test, display: r.display, unit: r.unit, enteredAt: r.enteredAt });

function OrderCard({
  row,
  picked,
  onToggle,
  onCall,
  onSendBack,
}: {
  row: LabAuthoriseRow;
  picked: Set<string>;
  onToggle: (ids: string[], on: boolean) => void;
  onCall?: (c: CallFor) => void;
  onSendBack: (b: { id: string; test: string }) => void;
}) {
  const { t } = useTranslation();
  const [trend, setTrend] = useState(false);
  const { ready } = signable(row);
  const all = ready.length > 0 && ready.every((id) => picked.has(id));
  return (
    <section
      aria-label={`${row.orderNo} ${row.patient.fullName}`}
      className={cn(
        'rounded-lg border',
        row.critical && 'border-red-500',
        !row.critical && row.abnormal && 'border-amber-400',
      )}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
        <span className="flex items-center gap-3">
          <Checkbox
            aria-label={t('lab.authorise.pickOrder', { order: row.orderNo })}
            className="size-5"
            checked={all}
            disabled={!ready.length}
            onCheckedChange={(v) => onToggle(ready, v === true)}
          />
          <PatientLine patient={row.patient} />
        </span>
        <span className="flex items-center gap-2 text-sm">
          {row.critical && <StatusBadge tone="danger">{t('lab.authorise.critical')}</StatusBadge>}
          {!row.critical && row.abnormal && (
            <StatusBadge tone="warning">{t('lab.authorise.abnormal')}</StatusBadge>
          )}
          <PriorityBadge priority={row.priority} />
          <Link to={`/lab/orders/${row.orderId}`} className="text-primary underline-offset-4 hover:underline">
            {row.orderNo}
          </Link>
        </span>
      </header>
      <table className="w-full text-sm">
        <tbody>
          {row.items.map((item) => {
            const r = resultOf(item);
            if (!r) return null;
            const blocked = r.critical && !r.criticalCalled;
            return (
              <tr key={item.id} className={cn('border-t', r.critical && 'bg-red-50')}>
                <td className="w-10 px-3 py-1">
                  <Checkbox
                    aria-label={t('lab.bench.pick', { test: item.test.name, patient: row.patient.fullName })}
                    className="size-5"
                    checked={picked.has(r.id)}
                    disabled={blocked}
                    onCheckedChange={(v) => onToggle([r.id], v === true)}
                  />
                </td>
                <td className="px-3 py-1">{item.test.name}</td>
                <td className="px-3 py-1 font-mono">
                  {r.display} {r.unit} <FlagBadge flag={r.flag} />
                  {r.deltaFail && <StatusBadge tone="warning">{t('lab.bench.deltaFail')}</StatusBadge>}
                </td>
                <td className="px-3 py-1 text-muted-foreground">
                  {referenceText(r.refLow, r.refHigh, r.refText)}
                </td>
                <td className="px-3 py-1 text-xs text-muted-foreground">
                  {r.enteredBy?.name} · {r.verifiedBy?.name}
                </td>
                <td className="px-3 py-1 text-right">
                  <span className="inline-flex gap-2">
                    {blocked && onCall && (
                      <Button
                        variant="destructive"
                        className="min-h-11"
                        onClick={() => onCall(callFor(item.test.name, r))}
                      >
                        <Phone aria-hidden />
                        {t('lab.critical.log')}
                      </Button>
                    )}
                    {blocked && !onCall && (
                      <StatusBadge tone="danger">{t('lab.authorise.needsCall')}</StatusBadge>
                    )}
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => onSendBack({ id: r.id, test: item.test.name })}
                    >
                      {t('lab.bench.sendBack')}
                    </Button>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-1 border-t px-3 text-sm text-muted-foreground hover:text-foreground"
        aria-expanded={trend}
        onClick={() => setTrend((v) => !v)}
      >
        {trend ? (
          <ChevronDown className="size-4" aria-hidden />
        ) : (
          <ChevronRight className="size-4" aria-hidden />
        )}
        {t('lab.authorise.trend')}
      </button>
      {trend && <Cumulative patientId={row.patient.id} codes={row.items.map((i) => i.test.code)} />}
    </section>
  );
}

/** The patient's earlier authorised values of these tests (newest last), as a small table. */
export function Cumulative({ patientId, codes }: { patientId: string; codes: string[] }) {
  const { t } = useTranslation();
  const data = useLabCumulative(patientId, { testCodes: codes.join(',') });
  if (data.isPending) return <Skeleton className="m-3 h-20" />;
  if (data.isError) return <ErrorState error={data.error} onRetry={() => void data.refetch()} />;
  const tests = data.data.tests.filter((x) => x.points.length);
  if (!tests.length)
    return <p className="px-3 py-2 text-sm text-muted-foreground">{t('lab.authorise.noTrend')}</p>;
  const dates = [...new Set(tests.flatMap((x) => x.points.map((p) => p.at)))].sort().slice(-6);
  return (
    <div className="overflow-x-auto px-3 pb-3">
      <table className="text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1 pr-4 text-left font-medium">{t('lab.bench.test')}</th>
            {dates.map((d) => (
              <th key={d} className="px-2 py-1 font-medium">
                {formatDate(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tests.map((x) => (
            <tr key={x.code} className="border-t">
              <td className="py-1 pr-4">
                {x.name} <span className="text-xs text-muted-foreground">{x.unit}</span>
              </td>
              {dates.map((d) => {
                const p = x.points.find((q) => q.at === d);
                return (
                  <td key={d} className="px-2 py-1 text-center font-mono">
                    {p ? (
                      <span className="inline-flex items-center gap-1">
                        {p.display} <FlagBadge flag={p.flag} />
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
