import { useQueryClient } from '@tanstack/react-query';
import { MessageCircleQuestion, Pill, Undo2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PharmacyIpOrder } from '@/api/generated/model';
import {
  useAnswerPharmacyOrderQuery,
  useCreatePharmacyIpReturn,
  useListPharmacyIpReturns,
  usePharmacyAdmissionOrders,
  usePharmacyIssuedForAdmission,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatDate } from '@/lib/format';
import { FormDialog, QtyInput } from './components';
import { invalidatePharmacyIp, ipErrorText, newKey, problemCode, RETURN_TONE } from './utils';

/**
 * The "Pharmacy" tab of the inpatient chart: the doctor answers the pharmacist's questions about an order; the nurse
 * sees what the pharmacy has issued for the patient and sends unused medicines back (a ward return, or a discharge
 * return when the patient goes home). Returns already sent show their status and credit.
 */
export function WardPharmacyTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const has = usePermissions();
  return (
    <div className="space-y-6">
      <Queries admissionId={admissionId} />
      {has('pharmacy.ip.view') && <Issued admissionId={admissionId} live={live} />}
    </div>
  );
}

function Queries({ admissionId }: { admissionId: string }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const orders = usePharmacyAdmissionOrders(admissionId);
  const open = (orders.data?.items ?? []).filter((o) => o.review?.status === 'QUERY' && !o.review.answerText);
  if (orders.isPending) return <Skeleton className="h-20 w-full" />;
  if (orders.isError) return <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />;
  if (open.length === 0) return null;
  return (
    <section aria-label={t('ipPharmacy.ward.queries')} className="space-y-2">
      <h2 className="flex items-center gap-2 font-semibold">
        <MessageCircleQuestion className="size-5 text-amber-600" aria-hidden />
        {t('ipPharmacy.ward.queries')}
      </h2>
      <ul className="space-y-2">
        {open.map((o) => (
          <QueryCard key={o.order.id} o={o} canAnswer={has('emr.write')} />
        ))}
      </ul>
    </section>
  );
}

function QueryCard({ o, canAnswer }: { o: PharmacyIpOrder; canAnswer: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const answer = useAnswerPharmacyOrderQuery();
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const send = () => {
    if (text.trim().length < 3) {
      setError(t('ipPharmacy.ward.answerRequired'));
      return;
    }
    answer.mutate(
      { orderId: o.order.id, data: { text: text.trim() } },
      {
        onSuccess: () => {
          toast.success(t('ipPharmacy.ward.answered'));
          setText('');
          void invalidatePharmacyIp(queryClient);
        },
        onError: (err) => toast.error(ipErrorText(t, err)),
      },
    );
  };
  return (
    <li className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/40 p-3">
      <p className="font-medium">
        {o.order.drugName} {o.order.dose} {o.order.doseUnit} · {o.order.frequency}
      </p>
      <p>
        <span className="font-medium">
          {t('ipPharmacy.ward.pharmacistAsks', { name: o.review!.reviewedBy.name })}
        </span>{' '}
        {o.review!.queryText}
      </p>
      {canAnswer && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Field data-invalid={!!error}>
            <FieldLabel htmlFor={`${id}-a`}>{t('ipPharmacy.ward.answer')}</FieldLabel>
            <Textarea
              id={`${id}-a`}
              rows={2}
              value={text}
              aria-invalid={!!error || undefined}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
            {error && <FieldError>{error}</FieldError>}
          </Field>
          <Button type="submit" className="min-h-11" disabled={answer.isPending}>
            {answer.isPending ? t('common.saving') : t('ipPharmacy.ward.sendAnswer')}
          </Button>
        </form>
      )}
    </li>
  );
}

function Issued({ admissionId, live }: { admissionId: string; live: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const issued = usePharmacyIssuedForAdmission(admissionId);
  const returns = useListPharmacyIpReturns({ admissionId });
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [kind, setKind] = useState<'WARD' | 'DISCHARGE' | null>(null);
  const items = issued.data?.items ?? [];
  const lines = Object.entries(picked).filter(([, n]) => n > 0);
  const canReturn = live && has('pharmacy.return.request');

  return (
    <>
      <section aria-label={t('ipPharmacy.ward.issued')} className="space-y-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Pill className="size-5 text-pharmacy" aria-hidden />
          {t('ipPharmacy.ward.issued')}
        </h2>
        {issued.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : issued.isError ? (
          <ErrorState error={issued.error} onRetry={() => void issued.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon={Pill} title={t('ipPharmacy.ward.noneIssued')} />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  {(['drug', 'batch', 'expiry', 'received', 'returned', 'returnable'] as const).map((c) => (
                    <th key={c} className="px-3 py-2 font-medium">
                      {t(`ipPharmacy.ward.cols.${c}`)}
                    </th>
                  ))}
                  {canReturn && <th className="px-3 py-2 font-medium">{t('ipPharmacy.ward.cols.send')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((p) => (
                  <tr key={p.pickId}>
                    <td className="px-3 py-2">
                      {p.item.name}
                      <span className="block font-mono text-xs text-muted-foreground">{p.indentNo}</span>
                    </td>
                    <td className="px-3 py-2 font-mono">{p.batchNo}</td>
                    <td className="px-3 py-2">{formatDate(p.expiry)}</td>
                    <td className="px-3 py-2 tabular-nums">{p.received}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {p.returned}
                      {p.pendingReturn > 0 && (
                        <span className="ml-1 text-xs">
                          ({t('ipPharmacy.ward.pending', { n: p.pendingReturn })})
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{p.returnable}</td>
                    {canReturn && (
                      <td className="px-3 py-2">
                        {p.returnable > 0 && (
                          <QtyInput
                            label={t('ipPharmacy.ward.returnQty', { drug: p.item.name })}
                            value={picked[p.pickId] ?? 0}
                            min={0}
                            max={p.returnable}
                            onChange={(n) =>
                              setPicked((s) => ({ ...s, [p.pickId]: Math.min(Math.max(n, 0), p.returnable) }))
                            }
                          />
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canReturn && items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" disabled={lines.length === 0} onClick={() => setKind('WARD')}>
              <Undo2 aria-hidden />
              {t('ipPharmacy.ward.returnWard')}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={lines.length === 0}
              onClick={() => setKind('DISCHARGE')}
            >
              {t('ipPharmacy.ward.returnDischarge')}
            </Button>
          </div>
        )}
      </section>
      {(returns.data?.items.length ?? 0) > 0 && (
        <section aria-label={t('ipPharmacy.ward.returns')} className="space-y-2">
          <h2 className="font-semibold">{t('ipPharmacy.ward.returns')}</h2>
          <ul className="divide-y rounded-lg border">
            {returns.data!.items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="font-mono">{r.returnNo}</span>
                <span>{t(`ipPharmacy.returnKind.${r.kind}`)}</span>
                <StatusBadge tone={RETURN_TONE[r.status] ?? 'neutral'}>
                  {t(`ipPharmacy.returnStatus.${r.status}`)}
                </StatusBadge>
                {r.status === 'ACCEPTED' && (
                  <span className="ml-auto">
                    {t('ipPharmacy.returns.credit')} <Money paise={r.credit} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {kind && (
        <ReturnDialog
          admissionId={admissionId}
          kind={kind}
          lines={lines.map(([pickId, qty]) => ({ pickId, qty }))}
          onClose={(sent) => {
            setKind(null);
            if (sent) setPicked({});
          }}
        />
      )}
    </>
  );
}

function ReturnDialog({
  admissionId,
  kind,
  lines,
  onClose,
}: {
  admissionId: string;
  kind: 'WARD' | 'DISCHARGE';
  lines: { pickId: string; qty: number }[];
  onClose: (sent: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreatePharmacyIpReturn();
  const [key, setKey] = useState(newKey);
  const [reason, setReason] = useState(kind === 'DISCHARGE' ? t('ipPharmacy.ward.dischargeReason') : '');
  const [error, setError] = useState<string>();
  const submit = () => {
    if (reason.trim().length < 3) {
      setError(t('ipPharmacy.ward.reasonRequired'));
      return;
    }
    create.mutate(
      { headers: { 'Idempotency-Key': key }, data: { admissionId, kind, reason: reason.trim(), lines } },
      {
        onSuccess: (r) => {
          toast.success(t('ipPharmacy.ward.returnSent', { no: r.returnNo }));
          void invalidatePharmacyIp(queryClient);
          onClose(true);
        },
        onError: (err) => {
          if (problemCode(err)) setKey(newKey());
          toast.error(ipErrorText(t, err));
        },
      },
    );
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose(false)}
      title={t(kind === 'WARD' ? 'ipPharmacy.ward.returnWard' : 'ipPharmacy.ward.returnDischarge')}
      description={t('ipPharmacy.ward.returnLines', { n: lines.length })}
      submitLabel={t('ipPharmacy.ward.send')}
      pending={create.isPending}
      onSubmit={submit}
    >
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor={`${id}-r`}>{t('ipPharmacy.ward.reason')}</FieldLabel>
        <Textarea
          id={`${id}-r`}
          rows={2}
          autoFocus
          value={reason}
          aria-invalid={!!error || undefined}
          onChange={(e) => {
            setReason(e.target.value);
            setError(undefined);
          }}
        />
        {error && <FieldError>{error}</FieldError>}
      </Field>
    </FormDialog>
  );
}
