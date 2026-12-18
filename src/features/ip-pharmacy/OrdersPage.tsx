import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CheckCircle2, MessageCircleQuestion, Pill, Send } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import type { PharmacyIpOrder } from '@/api/generated/model';
import {
  useCreatePharmacyIssue,
  usePharmacyAdmissionOrders,
  usePharmacyDischargeClear,
  useQueryPharmacyOrder,
  useVerifyPharmacyOrder,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { useListStockItems } from '@/api/generated/stock/stock';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FormDialog, QtyInput } from './components';
import {
  canIssue,
  invalidatePharmacyIp,
  ipErrorText,
  newKey,
  PRIORITY_TONE,
  problemCode,
  statTone,
  suggestedQty,
  waitText,
  WORKLIST_POLL_MS,
} from './utils';

/**
 * /pharmacy/ip/admissions/:admissionId: one inpatient's medication orders for the pharmacist. Each order shows the
 * doctor's warnings; the pharmacist verifies it (the stock item and units per dose) or asks the doctor a question.
 * Only verified, running orders can be ticked for an issue: "no dispense without verification".
 */
export function OrdersPage() {
  const { admissionId = '' } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const focusOrder = params.get('order');
  const query = usePharmacyAdmissionOrders(admissionId, { query: { refetchInterval: WORKLIST_POLL_MS } });
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [key, setKey] = useState(newKey);
  const [verifying, setVerifying] = useState<PharmacyIpOrder | null>(null);
  const [asking, setAsking] = useState<PharmacyIpOrder | null>(null);
  const issue = useCreatePharmacyIssue();
  const clear = usePharmacyDischargeClear();

  const items = useMemo(() => query.data?.items ?? [], [query.data]);

  const first = items[0];
  const lines = Object.entries(picked).filter(([, qty]) => qty > 0);
  const send = () =>
    issue.mutate(
      {
        headers: { 'Idempotency-Key': key },
        data: { admissionId, lines: lines.map(([orderId, qty]) => ({ orderId, qty })) },
      },
      {
        onSuccess: (indent) => {
          toast.success(t('ipPharmacy.issue.created', { no: indent.indentNo }));
          void invalidatePharmacyIp(queryClient);
          void navigate(`/pharmacy/indents/${indent.id}`);
        },
        onError: (err) => {
          // a business refusal (not verified, no stock …) needs a fresh key for the corrected request
          if (problemCode(err)) setKey(newKey());
          toast.error(ipErrorText(t, err));
        },
      },
    );
  const pharmacyClear = () =>
    clear.mutate(
      { admissionId, data: {} },
      {
        onSuccess: (r) =>
          toast.success(r.cleared ? t('ipPharmacy.clear.done') : t('ipPharmacy.clear.already')),
        onError: (err) => toast.error(ipErrorText(t, err)),
      },
    );

  return (
    <div className="space-y-4">
      <Link
        to="/pharmacy/ip"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('ipPharmacy.back')}
      </Link>
      <PageHeader
        title={first ? `${first.patient.name} · ${first.admission.ipNo}` : t('ipPharmacy.orders.title')}
        description={
          first
            ? [first.patient.uhid, first.admission.ward?.name, first.admission.bedCode]
                .filter(Boolean)
                .join(' · ')
            : t('ipPharmacy.orders.description')
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="min-h-11" asChild>
              <Link to={`/pharmacy/indents?admissionId=${admissionId}`}>{t('ipPharmacy.orders.issues')}</Link>
            </Button>
            <Can permission="pharmacy.return">
              <Button
                variant="outline"
                className="min-h-11"
                disabled={clear.isPending}
                onClick={pharmacyClear}
              >
                <CheckCircle2 aria-hidden />
                {t('ipPharmacy.clear.button')}
              </Button>
            </Can>
          </div>
        }
      />
      {query.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Pill} title={t('ipPharmacy.orders.none')} />
      ) : (
        <ul className="space-y-3">
          {items.map((o) => (
            <OrderCard
              key={o.order.id}
              o={o}
              focused={o.order.id === focusOrder}
              qty={picked[o.order.id]}
              onQty={(n) =>
                setPicked((p) => {
                  const next = { ...p };
                  if (n === undefined) delete next[o.order.id];
                  else next[o.order.id] = n;
                  return next;
                })
              }
              onVerify={() => setVerifying(o)}
              onAsk={() => setAsking(o)}
            />
          ))}
        </ul>
      )}
      {lines.length > 0 && (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-lg border bg-background p-3 shadow-md">
          <p className="font-medium">{t('ipPharmacy.issue.selected', { n: lines.length })}</p>
          <Button className="ml-auto min-h-11" disabled={issue.isPending} onClick={send}>
            <Send aria-hidden />
            {issue.isPending ? t('common.saving') : t('ipPharmacy.issue.send')}
          </Button>
        </div>
      )}
      {verifying && <VerifyDialog o={verifying} onClose={() => setVerifying(null)} />}
      {asking && <QueryDialog o={asking} onClose={() => setAsking(null)} />}
    </div>
  );
}

function OrderCard({
  o,
  focused,
  qty,
  onQty,
  onVerify,
  onAsk,
}: {
  o: PharmacyIpOrder;
  focused: boolean;
  qty: number | undefined;
  onQty: (n: number | undefined) => void;
  onVerify: () => void;
  onAsk: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const has = usePermissions();
  const running = o.order.status === 'ACTIVE';
  const issuable = canIssue(o);
  const r = o.review;
  return (
    <li
      className={cn('space-y-2 rounded-lg border p-4', focused && 'ring-2 ring-pharmacy')}
      aria-label={o.order.drugName}
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">
            {o.order.drugName}
            {o.order.genericName && o.order.genericName !== o.order.drugName && (
              <span className="ml-2 text-sm font-normal text-muted-foreground">({o.order.genericName})</span>
            )}
          </p>
          <p>
            {o.order.dose} {o.order.doseUnit} · {o.order.route} · {o.order.frequency}
            {o.order.prn && ` · ${t('ipPharmacy.prn')}`}
            {o.order.durationDays != null && ` · ${t('ipPharmacy.days', { n: o.order.durationDays })}`}
          </p>
          {o.order.instructions && <p className="text-sm text-muted-foreground">{o.order.instructions}</p>}
          <p className="text-sm text-muted-foreground">
            {o.order.orderNo} · {o.order.orderedBy.name} · {formatDateTime(o.order.orderedAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={PRIORITY_TONE[o.order.priority] ?? 'neutral'}>
            {t(`ipPharmacy.priority.${o.order.priority}`)}
          </StatusBadge>
          {o.order.priority === 'STAT' && o.issuedUnits === 0 && (
            <StatusBadge tone={statTone(o)}>{waitText(t, o.waitingMinutes)}</StatusBadge>
          )}
          {o.order.highRisk && <StatusBadge tone="danger">{t('ipPharmacy.highRisk')}</StatusBadge>}
          {!running && (
            <StatusBadge tone="neutral">{t(`ipPharmacy.orderStatus.${o.order.status}`)}</StatusBadge>
          )}
        </div>
      </div>
      {o.order.warnings.length > 0 && (
        <ul className="space-y-1 rounded-md bg-amber-50 p-2 text-sm text-amber-900">
          {o.order.warnings.map((w, i) => (
            <li key={i} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {w.message}
            </li>
          ))}
        </ul>
      )}
      <div className="text-sm">
        {r?.status === 'VERIFIED' ? (
          <p className="text-emerald-800">
            {t('ipPharmacy.review.verifiedBy', {
              item: r.item?.name ?? o.item?.name ?? '—',
              units: r.unitsPerDose,
              name: r.reviewedBy.name,
            })}
          </p>
        ) : r?.status === 'QUERY' ? (
          <div className="space-y-1 rounded-md border border-amber-300 p-2">
            <p>
              <span className="font-medium">{t('ipPharmacy.review.query')}:</span> {r.queryText}
            </p>
            {r.answerText ? (
              <p>
                <span className="font-medium">
                  {t('ipPharmacy.review.answer', { name: r.answeredBy?.name })}:
                </span>{' '}
                {r.answerText}
              </p>
            ) : (
              <p className="text-muted-foreground">{t('ipPharmacy.review.waiting')}</p>
            )}
          </div>
        ) : (
          <p className="font-medium text-amber-800">{t('ipPharmacy.review.needed')}</p>
        )}
        {o.issuedUnits > 0 && <p>{t('ipPharmacy.issuedUnits', { n: o.issuedUnits })}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {running && has('pharmacy.ip.verify') && (
          <>
            <Button
              variant={r?.status === 'VERIFIED' ? 'outline' : 'default'}
              className="min-h-11"
              onClick={onVerify}
            >
              <CheckCircle2 aria-hidden />
              {r?.status === 'VERIFIED' ? t('ipPharmacy.verify.again') : t('ipPharmacy.verify.button')}
            </Button>
            <Button variant="outline" className="min-h-11" onClick={onAsk}>
              <MessageCircleQuestion aria-hidden />
              {t('ipPharmacy.query.button')}
            </Button>
          </>
        )}
        {running && has('pharmacy.ip.dispense') && (
          <div className="ml-auto flex items-center gap-2">
            <input
              id={`${id}-pick`}
              type="checkbox"
              className="size-5"
              disabled={!issuable}
              checked={qty !== undefined}
              onChange={(e) => onQty(e.target.checked ? suggestedQty(o) : undefined)}
            />
            <label htmlFor={`${id}-pick`} className={cn('text-sm', !issuable && 'text-muted-foreground')}>
              {issuable ? t('ipPharmacy.issue.tick') : t('ipPharmacy.issue.verifyFirst')}
            </label>
            {qty !== undefined && (
              <QtyInput label={t('ipPharmacy.issue.qty')} value={qty} min={1} onChange={(n) => onQty(n)} />
            )}
          </div>
        )}
      </div>
    </li>
  );
}

const verifySchema = z.object({
  itemId: z.string(),
  unitsPerDose: z.string().regex(/^(|[1-9]\d?|100)$/, 'ipPharmacy.verify.e.units'),
  note: z.string().max(500),
});

function VerifyDialog({ o, onClose }: { o: PharmacyIpOrder; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const verify = useVerifyPharmacyOrder();
  const [search, setSearch] = useState(o.order.genericName || o.order.drugName);
  const chosen = o.review?.item ?? o.item;
  const form = useForm<z.infer<typeof verifySchema>>({
    resolver: zodResolver(verifySchema),
    defaultValues: {
      itemId: chosen?.id ?? '',
      unitsPerDose: o.review ? String(o.review.unitsPerDose) : '',
      note: '',
    },
  });
  const items = useListStockItems(
    { search: search.trim(), active: 'true', pageSize: 20 },
    {
      query: { enabled: !chosen && search.trim().length >= 2 },
    },
  );
  const options = useMemo<[string, string][]>(
    () =>
      chosen
        ? [[chosen.id, `${chosen.name} (${chosen.code})`]]
        : (items.data?.items ?? []).map((i) => [i.id, `${i.name} (${i.code})`]),
    [chosen, items.data],
  );
  const err = form.formState.errors;
  const submit = form.handleSubmit((v) =>
    verify.mutate(
      {
        orderId: o.order.id,
        data: {
          ...(v.itemId ? { itemId: v.itemId } : {}),
          ...(v.unitsPerDose ? { unitsPerDose: Number(v.unitsPerDose) } : {}),
          note: v.note.trim(),
        },
      },
      {
        onSuccess: () => {
          toast.success(t('ipPharmacy.verify.done', { drug: o.order.drugName }));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (e) => {
          if (problemCode(e) === 'ITEM_REQUIRED')
            form.setError('itemId', { message: 'ipPharmacy.errors.ITEM_REQUIRED' }, { shouldFocus: true });
          else toast.error(ipErrorText(t, e));
        },
      },
    ),
  );
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.verify.title', { drug: o.order.drugName })}
      description={`${o.order.dose} ${o.order.doseUnit} · ${o.order.route} · ${o.order.frequency}`}
      submitLabel={t('ipPharmacy.verify.button')}
      pending={verify.isPending}
      onSubmit={() => void submit()}
    >
      {!chosen && (
        <Field>
          <FieldLabel htmlFor={`${id}-search`}>{t('ipPharmacy.verify.search')}</FieldLabel>
          <Input
            id={`${id}-search`}
            className="h-11"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
      )}
      <Field data-invalid={!!err.itemId}>
        <FieldLabel htmlFor={`${id}-item`}>{t('ipPharmacy.verify.item')}</FieldLabel>
        <NativeSelect
          id={`${id}-item`}
          emptyLabel={t('ipPharmacy.verify.pickItem')}
          options={options}
          aria-invalid={!!err.itemId || undefined}
          {...form.register('itemId')}
        />
        {err.itemId?.message && <FieldError>{t(err.itemId.message)}</FieldError>}
      </Field>
      <Field data-invalid={!!err.unitsPerDose}>
        <FieldLabel htmlFor={`${id}-units`}>{t('ipPharmacy.verify.units')}</FieldLabel>
        <Input
          id={`${id}-units`}
          inputMode="numeric"
          className="h-11 w-32"
          placeholder={t('ipPharmacy.verify.unitsAuto')}
          aria-invalid={!!err.unitsPerDose || undefined}
          {...form.register('unitsPerDose')}
        />
        {err.unitsPerDose?.message && <FieldError>{t(err.unitsPerDose.message)}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>{t('ipPharmacy.note')}</FieldLabel>
        <Textarea id={`${id}-note`} rows={2} {...form.register('note')} />
      </Field>
    </FormDialog>
  );
}

const querySchema = z.object({ text: z.string().trim().min(3, 'ipPharmacy.query.e.text').max(1000) });

function QueryDialog({ o, onClose }: { o: PharmacyIpOrder; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const ask = useQueryPharmacyOrder();
  const form = useForm<z.infer<typeof querySchema>>({
    resolver: zodResolver(querySchema),
    defaultValues: { text: '' },
  });
  const err = form.formState.errors.text;
  const submit = form.handleSubmit((v) =>
    ask.mutate(
      { orderId: o.order.id, data: { text: v.text } },
      {
        onSuccess: () => {
          toast.success(t('ipPharmacy.query.sent'));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (e) => toast.error(ipErrorText(t, e)),
      },
    ),
  );
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.query.title', { drug: o.order.drugName })}
      description={t('ipPharmacy.query.description', { doctor: o.order.orderedBy.name })}
      submitLabel={t('ipPharmacy.query.send')}
      pending={ask.isPending}
      onSubmit={() => void submit()}
    >
      <Field data-invalid={!!err}>
        <FieldLabel htmlFor={`${id}-text`}>{t('ipPharmacy.query.text')}</FieldLabel>
        <Textarea
          id={`${id}-text`}
          rows={3}
          autoFocus
          aria-invalid={!!err || undefined}
          {...form.register('text')}
        />
        {err?.message && <FieldError>{t(err.message)}</FieldError>}
      </Field>
    </FormDialog>
  );
}
