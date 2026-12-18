import { useQueryClient } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import type { PharmacyIpReturn } from '@/api/generated/model';
import {
  useAcceptPharmacyIpReturn,
  useListPharmacyIpReturns,
  useRejectPharmacyIpReturn,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { FormDialog, QtyInput, WitnessFields, type WitnessValue } from './components';
import {
  invalidatePharmacyIp,
  ipErrorText,
  needsWitness,
  problemCode,
  RETURN_TONE,
  WARD_POLL_MS,
} from './utils';

const CONDITIONS = ['RESALEABLE', 'QUARANTINE', 'DAMAGED'] as const;
type Condition = (typeof CONDITIONS)[number];

/**
 * /pharmacy/ip/returns: medicines the wards send back (ward returns and discharge returns). The pharmacist counts
 * each line and marks its condition; accepted units are credited on the patient's charge once (resaleable ones go
 * back on the shelf). A discharge return clears the pharmacy item of the discharge checklist.
 */
export function ReturnsPage() {
  const { t } = useTranslation();
  const id = useId();
  const has = usePermissions();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'REQUESTED';
  const list = useListPharmacyIpReturns(
    status ? { status: status as 'REQUESTED' | 'ACCEPTED' | 'REJECTED' } : {},
    { query: { refetchInterval: WARD_POLL_MS } },
  );
  const [accepting, setAccepting] = useState<PharmacyIpReturn | null>(null);
  const [rejecting, setRejecting] = useState<PharmacyIpReturn | null>(null);
  const queryClient = useQueryClient();
  const reject = useRejectPharmacyIpReturn();
  const items = list.data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title={t('ipPharmacy.returns.title')} description={t('ipPharmacy.returns.description')} />
      <Field className="w-full sm:w-64">
        <FieldLabel htmlFor={`${id}-status`}>{t('ipPharmacy.indents.status')}</FieldLabel>
        <NativeSelect
          id={`${id}-status`}
          value={status}
          emptyLabel={t('ipPharmacy.indents.allStatuses')}
          onChange={(e) => setParams({ status: e.target.value }, { replace: true })}
          options={(['REQUESTED', 'ACCEPTED', 'REJECTED'] as const).map((s) => [
            s,
            t(`ipPharmacy.returnStatus.${s}`),
          ])}
        />
      </Field>
      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Undo2} title={t('ipPharmacy.returns.none')} />
      ) : (
        <ul className="space-y-3">
          {items.map((r) => (
            <li key={r.id} className="space-y-2 rounded-lg border p-4" aria-label={r.returnNo}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold">{r.returnNo}</span>
                <StatusBadge tone={RETURN_TONE[r.status] ?? 'neutral'}>
                  {t(`ipPharmacy.returnStatus.${r.status}`)}
                </StatusBadge>
                <StatusBadge tone={r.kind === 'DISCHARGE' ? 'info' : 'neutral'}>
                  {t(`ipPharmacy.returnKind.${r.kind}`)}
                </StatusBadge>
                <Link
                  to={`/pharmacy/ip/admissions/${r.admission.id}`}
                  className="min-h-11 content-center underline"
                >
                  {r.patient.name} · {r.admission.ipNo}
                </Link>
                {r.status === 'ACCEPTED' && (
                  <span className="ml-auto text-sm">
                    {t('ipPharmacy.returns.credit')} <Money paise={r.credit} className="font-semibold" />
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {r.reason} · {r.requestedBy.name} · {formatDateTime(r.requestedAt)}
              </p>
              <ul className="text-sm">
                {r.lines.map((l) => (
                  <li key={l.id}>
                    {l.item.name} · <span className="font-mono">{l.batchNo}</span> ·{' '}
                    {t('ipPharmacy.returns.qty', { n: l.qty, unit: l.item.unit })}
                    {l.acceptedQty !== null &&
                      ` → ${t('ipPharmacy.returns.accepted', { n: l.acceptedQty })}${
                        l.condition ? ` (${t(`ipPharmacy.condition.${l.condition}`)})` : ''
                      }`}
                  </li>
                ))}
              </ul>
              {r.rejectReason && <p className="text-sm text-red-800">{r.rejectReason}</p>}
              {r.status === 'REQUESTED' && has('pharmacy.return') && (
                <div className="flex flex-wrap gap-2">
                  <Button className="min-h-11" onClick={() => setAccepting(r)}>
                    {t('ipPharmacy.returns.accept')}
                  </Button>
                  <Button variant="outline" className="min-h-11" onClick={() => setRejecting(r)}>
                    {t('ipPharmacy.returns.reject')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {accepting && <AcceptDialog r={accepting} onClose={() => setAccepting(null)} />}
      <ReasonDialog
        open={!!rejecting}
        onOpenChange={(open) => !open && setRejecting(null)}
        title={t('ipPharmacy.returns.rejectTitle', { no: rejecting?.returnNo ?? '' })}
        confirmLabel={t('ipPharmacy.returns.reject')}
        minLength={3}
        pending={reject.isPending}
        onConfirm={(reason) =>
          rejecting &&
          reject.mutate(
            { id: rejecting.id, data: { reason } },
            {
              onSuccess: () => {
                setRejecting(null);
                toast.success(t('ipPharmacy.returns.rejected'));
                void invalidatePharmacyIp(queryClient);
              },
              onError: (err) => toast.error(ipErrorText(t, err)),
            },
          )
        }
      />
    </div>
  );
}

function AcceptDialog({ r, onClose }: { r: PharmacyIpReturn; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const accept = useAcceptPharmacyIpReturn();
  const [lines, setLines] = useState(() =>
    Object.fromEntries(r.lines.map((l) => [l.id, { qty: l.qty, condition: 'RESALEABLE' as Condition }])),
  );
  const [needWitness, setNeedWitness] = useState(needsWitness(r.lines.map((l) => l.item.schedule)));
  const [witness, setWitness] = useState<WitnessValue>({ username: '', password: '' });
  const [witnessError, setWitnessError] = useState<string>();

  const submit = () => {
    if (needWitness && (!witness.username.trim() || !witness.password)) {
      setWitnessError(t('ipPharmacy.witness.required'));
      return;
    }
    accept.mutate(
      {
        id: r.id,
        data: {
          lines: r.lines.map((l) => ({
            lineId: l.id,
            acceptedQty: lines[l.id]!.qty,
            condition: lines[l.id]!.condition,
          })),
          ...(needWitness ? { witness: { ...witness, username: witness.username.trim() } } : {}),
        },
      },
      {
        onSuccess: (done) => {
          toast.success(t('ipPharmacy.returns.acceptedToast', { no: done.returnNo }));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (err) => {
          const code = problemCode(err);
          if (code === 'WITNESS_REQUIRED') {
            setNeedWitness(true);
            setWitnessError(t('ipPharmacy.witness.required'));
          } else if (code === 'WITNESS_INVALID') setWitnessError(ipErrorText(t, err));
          else toast.error(ipErrorText(t, err));
        },
      },
    );
  };

  return (
    <FormDialog
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.returns.acceptTitle', { no: r.returnNo })}
      description={`${r.patient.name} · ${r.admission.ipNo}`}
      submitLabel={t('ipPharmacy.returns.accept')}
      pending={accept.isPending}
      onSubmit={submit}
    >
      <ul className="divide-y rounded-md border">
        {r.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-end gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{l.item.name}</span>
              <span className="block font-mono text-sm text-muted-foreground">
                {l.batchNo} · {t('ipPharmacy.returns.qty', { n: l.qty, unit: l.item.unit })}
              </span>
            </span>
            <QtyInput
              label={t('ipPharmacy.returns.acceptedQty', { drug: l.item.name })}
              value={lines[l.id]!.qty}
              min={0}
              max={l.qty}
              onChange={(n) =>
                setLines((s) => ({ ...s, [l.id]: { ...s[l.id]!, qty: Math.min(Math.max(n, 0), l.qty) } }))
              }
            />
            <Field className="w-44">
              <FieldLabel htmlFor={`${id}-${l.id}`}>{t('ipPharmacy.returns.condition')}</FieldLabel>
              <NativeSelect
                id={`${id}-${l.id}`}
                value={lines[l.id]!.condition}
                onChange={(e) =>
                  setLines((s) => ({ ...s, [l.id]: { ...s[l.id]!, condition: e.target.value as Condition } }))
                }
                options={CONDITIONS.map((c) => [c, t(`ipPharmacy.condition.${c}`)])}
              />
            </Field>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{t('ipPharmacy.returns.creditHint')}</p>
      {needWitness && <WitnessFields value={witness} onChange={setWitness} error={witnessError} />}
    </FormDialog>
  );
}
