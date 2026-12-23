import { useQueryClient } from '@tanstack/react-query';
import { PackageCheck, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  useAliquotLabSample,
  useLabWorklist,
  useReceiveLabSamples,
  useRejectLabSample,
} from '@/api/generated/lab/lab';
import type {
  AliquotLabSampleBodyDepartment,
  LabReceiveResult,
  LabWorklistRowPatient,
  RejectLabSampleBodyReason,
} from '@/api/generated/model';
import { PageHeader } from '@/components/hms/PageHeader';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { LabNav } from './components';
import { DEPARTMENTS, invalidateLab, labErrorText, parseSampleNos } from './utils';

const REASONS: RejectLabSampleBodyReason[] = [
  'HAEMOLYSED',
  'CLOTTED',
  'INSUFFICIENT',
  'WRONG_TUBE',
  'MISLABELLED',
  'DELAYED',
  'OTHER',
];

/** A received tube as the bench worklist shows it: its id (for reject / aliquot), patient, bench and tests. */
type Found = {
  sampleId: string;
  sampleNo: string;
  patient: LabWorklistRowPatient;
  department: AliquotLabSampleBodyDepartment;
  tests: string[];
};

/**
 * /lab/receive (spec W3): the lab scans the tubes of a transport box. Each scan joins the batch; "Receive" sends
 * them at once (with the box and its temperature) and the panel shows what was received, already in, not collected,
 * unknown, and which tubes of the expected list did not arrive. Any received tube can be rejected (a new tube is
 * asked for) or split into an aliquot for another bench.
 */
export function ReceivePage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const [batch, setBatch] = useState<string[]>([]);
  const [expected, setExpected] = useState('');
  const [box, setBox] = useState('');
  const [temperature, setTemperature] = useState('');
  const [scan, setScan] = useState<ScanState>(null);
  const [result, setResult] = useState<LabReceiveResult | null>(null);
  const [rejecting, setRejecting] = useState<Found | null>(null);
  const [splitting, setSplitting] = useState<Found | null>(null);
  const receive = useReceiveLabSamples();
  // received tubes waiting for results are on the worklist: it tells what a received sample no. is
  const worklist = useLabWorklist({ status: 'TO_ENTER', limit: 500 });
  const bySampleNo = useMemo(() => {
    const map = new Map<string, Found>();
    for (const row of worklist.data ?? []) {
      const { sampleId } = row.item;
      if (!row.sampleNo || !sampleId) continue;
      const key = row.sampleNo.toUpperCase();
      const found = map.get(key);
      if (found) found.tests.push(row.item.test.code);
      else
        map.set(key, {
          sampleId,
          sampleNo: row.sampleNo,
          patient: row.patient,
          department: row.item.test.department,
          tests: [row.item.test.code],
        });
    }
    return map;
  }, [worklist.data]);

  const onScan = (code: string) => {
    const nos = parseSampleNos(code);
    if (!nos.length) return;
    const fresh = nos.filter((n) => !batch.includes(n));
    setBatch((b) => [...b, ...fresh]);
    setScan(
      fresh.length
        ? { tone: 'ok', message: t('lab.receive.added', { sample: fresh.join(', ') }) }
        : { tone: 'error', message: t('lab.receive.repeat', { sample: nos.join(', ') }) },
    );
  };
  const submit = () => {
    const temp = temperature.trim() === '' ? null : Number(temperature.replace(',', '.'));
    if (temp !== null && !Number.isFinite(temp)) {
      toast.error(t('lab.errors.form.number'));
      return;
    }
    const expectedNos = parseSampleNos(expected);
    receive.mutate(
      {
        data: {
          sampleNos: batch,
          ...(expectedNos.length ? { expectedSampleNos: expectedNos } : {}),
          transportBox: box.trim() || null,
          temperatureC: temp,
        },
      },
      {
        onSuccess: (r) => {
          setResult(r);
          setBatch([]);
          setExpected('');
          toast.success(t('lab.receive.done', { count: r.received.length }));
          void invalidateLab(queryClient);
        },
        onError: (e) => toast.error(labErrorText(t, e)),
      },
    );
  };
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.receive.title')} description={t('lab.receive.description')} />
      <LabNav />
      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-label={t('lab.receive.batch')} className="space-y-3 rounded-lg border p-4">
          <ScanInput label={t('lab.receive.scan')} onScan={onScan} state={scan} autoFocus />
          <ul className="flex min-h-11 flex-wrap gap-2" aria-label={t('lab.receive.scanned')}>
            {batch.map((no) => {
              return (
                <li key={no} className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-sm">
                  <span className="font-mono">{no}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9"
                    aria-label={t('lab.receive.remove', { sample: no })}
                    onClick={() => setBatch((b) => b.filter((x) => x !== no))}
                  >
                    <X aria-hidden />
                  </Button>
                </li>
              );
            })}
            {batch.length === 0 && (
              <li className="text-sm text-muted-foreground">{t('lab.receive.empty')}</li>
            )}
          </ul>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id={`${id}-box`} label={t('lab.receive.box')}>
              <Input id={`${id}-box`} className="h-11" value={box} onChange={(e) => setBox(e.target.value)} />
            </FormField>
            <FormField id={`${id}-temp`} label={t('lab.receive.temperature')}>
              <Input
                id={`${id}-temp`}
                className="h-11"
                inputMode="decimal"
                value={temperature}
                onChange={(e) => setTemperature(e.target.value)}
              />
            </FormField>
          </div>
          <FormField id={`${id}-exp`} label={t('lab.receive.expected')} hint={t('lab.receive.expectedHint')}>
            <Textarea
              id={`${id}-exp`}
              rows={2}
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
            />
          </FormField>
          <Button className="min-h-11 w-full" disabled={!batch.length || receive.isPending} onClick={submit}>
            <PackageCheck aria-hidden />
            {t('lab.receive.submit', { count: batch.length })}
          </Button>
        </section>
        <section aria-label={t('lab.receive.result')} className="space-y-3">
          {result ? (
            <ReceiveResult
              result={result}
              find={(no) => bySampleNo.get(no.toUpperCase())}
              onReject={setRejecting}
              onSplit={setSplitting}
            />
          ) : (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t('lab.receive.resultHint')}
            </p>
          )}
        </section>
      </div>
      <RejectDialog found={rejecting} onClose={() => setRejecting(null)} />
      <AliquotDialog found={splitting} onClose={() => setSplitting(null)} />
    </div>
  );
}

const GROUPS: { key: keyof LabReceiveResult; tone: 'success' | 'info' | 'warning' | 'danger' }[] = [
  { key: 'received', tone: 'success' },
  { key: 'alreadyReceived', tone: 'info' },
  { key: 'notCollected', tone: 'warning' },
  { key: 'unknown', tone: 'danger' },
  { key: 'missing', tone: 'danger' },
];

/** What the receive call did, tube by tube (spec W3 "result panel"). */
function ReceiveResult({
  result,
  find,
  onReject,
  onSplit,
}: {
  result: LabReceiveResult;
  find: (sampleNo: string) => Found | undefined;
  onReject: (f: Found) => void;
  onSplit: (f: Found) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {GROUPS.filter((g) => result[g.key].length > 0).map((g) => (
        <div key={g.key} className="rounded-lg border p-3" data-testid={`receive-${g.key}`}>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <StatusBadge tone={g.tone}>{result[g.key].length}</StatusBadge>
            {t(`lab.receive.groups.${g.key}`)}
          </h2>
          <ul className="space-y-2">
            {result[g.key].map((no) => {
              const f = find(no);
              return (
                <li key={no} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="space-y-0.5">
                    <span className="font-mono">{no}</span>
                    {f && (
                      <span className="block text-muted-foreground">
                        {f.patient.fullName} · {f.patient.uhid} · {t(`lab.department.${f.department}`)} ·{' '}
                        {f.tests.join(', ')}
                      </span>
                    )}
                  </span>
                  {f && (g.key === 'received' || g.key === 'alreadyReceived') && (
                    <span className="flex gap-2">
                      <Button variant="outline" className="min-h-11" onClick={() => onSplit(f)}>
                        {t('lab.receive.aliquot')}
                      </Button>
                      <Button
                        variant="outline"
                        className="min-h-11 text-destructive"
                        onClick={() => onReject(f)}
                      >
                        {t('lab.receive.reject')}
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function RejectDialog({ found, onClose }: { found: Found | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const reject = useRejectLabSample();
  const [reason, setReason] = useState<RejectLabSampleBodyReason | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const close = () => {
    setReason('');
    setNote('');
    setError(undefined);
    onClose();
  };
  return (
    <FormDialog
      open={!!found}
      onOpenChange={(v) => !v && close()}
      title={t('lab.receive.rejectTitle', { sample: found?.sampleNo ?? '' })}
      description={t('lab.receive.rejectHint')}
      submitLabel={t('lab.receive.reject')}
      pending={reject.isPending}
      onSubmit={() => {
        if (!found) return;
        if (!reason) return setError(t('lab.errors.form.required'));
        if (reason === 'OTHER' && note.trim().length < 3) return setError(t('lab.errors.form.reason'));
        reject.mutate(
          { id: found.sampleId, data: { reason, note: note.trim() || null } },
          {
            onSuccess: () => {
              toast.success(t('lab.receive.rejected'));
              void invalidateLab(queryClient);
              close();
            },
            onError: (e) => setError(labErrorText(t, e)),
          },
        );
      }}
    >
      <FormField id={`${id}-r`} label={t('lab.receive.reason')}>
        <NativeSelect
          id={`${id}-r`}
          value={reason}
          onChange={(e) => setReason(e.target.value as RejectLabSampleBodyReason)}
          emptyLabel={t('lab.choose')}
          options={REASONS.map((r) => [r, t(`lab.rejectReason.${r}`)])}
        />
      </FormField>
      <FormField id={`${id}-n`} label={t('lab.receive.note')}>
        <Input id={`${id}-n`} className="h-11" value={note} onChange={(e) => setNote(e.target.value)} />
      </FormField>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}

function AliquotDialog({ found, onClose }: { found: Found | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const split = useAliquotLabSample();
  const [department, setDepartment] = useState<AliquotLabSampleBodyDepartment | ''>('');
  const close = () => {
    setDepartment('');
    onClose();
  };
  return (
    <FormDialog
      open={!!found}
      onOpenChange={(v) => !v && close()}
      title={t('lab.receive.aliquotTitle', { sample: found?.sampleNo ?? '' })}
      description={t('lab.receive.aliquotHint')}
      submitLabel={t('lab.receive.aliquot')}
      pending={split.isPending}
      onSubmit={() =>
        found &&
        department &&
        split.mutate(
          { id: found.sampleId, data: { department } },
          {
            onSuccess: () => {
              toast.success(t('lab.receive.aliquotDone'));
              void invalidateLab(queryClient);
              close();
            },
            onError: (e) => toast.error(labErrorText(t, e)),
          },
        )
      }
    >
      <FormField id={`${id}-d`} label={t('lab.department.label')}>
        <NativeSelect
          id={`${id}-d`}
          value={department}
          onChange={(e) => setDepartment(e.target.value as AliquotLabSampleBodyDepartment)}
          emptyLabel={t('lab.choose')}
          options={DEPARTMENTS.filter((d) => d !== found?.department).map((d) => [
            d,
            t(`lab.department.${d}`),
          ])}
        />
      </FormField>
    </FormDialog>
  );
}
