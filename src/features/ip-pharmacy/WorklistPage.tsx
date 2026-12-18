import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ClipboardList, PackageCheck, ShoppingCart, Timer } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useListIpdWards } from '@/api/generated/ipd/ipd';
import type { PharmacyIndent, PharmacyIpOrder } from '@/api/generated/model';
import {
  usePharmacyIpWorklist,
  useRunPharmacyCartFill,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { Can } from '@/auth/Can';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  INDENT_TONE,
  indentFor,
  invalidatePharmacyIp,
  ipErrorText,
  PRIORITY_TONE,
  statTone,
  waitText,
  WORKLIST_POLL_MS,
} from './utils';

const WARD_KEY = 'hms.pharmacy.ward';

/**
 * /pharmacy/ip: the inpatient pharmacist's worklist (M05 IP). Five lanes: STAT orders (longest waiting first, with
 * the clock), new orders, the cart fill, floor stock / transfers and patient issues on their way. It refreshes every
 * 5 s, so a STAT order shows within seconds of the doctor signing it.
 */
export function WorklistPage() {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [wardId, setWardId] = useState(() => localStorage.getItem(WARD_KEY) ?? '');
  const wards = useListIpdWards({ includeInactive: 'false' }, { query: { retry: false } });
  const list = usePharmacyIpWorklist(wardId ? { wardId } : {}, {
    query: { refetchInterval: WORKLIST_POLL_MS },
  });
  const cartFill = useRunPharmacyCartFill();

  const pickWard = (next: string) => {
    setWardId(next);
    if (next) localStorage.setItem(WARD_KEY, next);
    else localStorage.removeItem(WARD_KEY);
  };
  const runCartFill = () =>
    cartFill.mutate(
      { data: wardId ? { wardId } : {} },
      {
        onSuccess: (r) => {
          toast.success(
            t('ipPharmacy.cartFill.done', {
              created: r.created.length,
              already: r.already,
              skipped: r.skipped.length,
            }),
          );
          void invalidatePharmacyIp(queryClient);
        },
        onError: (err) => toast.error(ipErrorText(t, err)),
      },
    );

  const w = list.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('ipPharmacy.worklist.title')}
        description={t('ipPharmacy.worklist.description')}
        actions={
          <Can permission="pharmacy.ip.dispense">
            <Button
              className="min-h-11"
              variant="outline"
              disabled={cartFill.isPending}
              onClick={runCartFill}
            >
              <ShoppingCart aria-hidden />
              {cartFill.isPending ? t('common.saving') : t('ipPharmacy.cartFill.run')}
            </Button>
          </Can>
        }
      />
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
        {w && (
          <p className="ml-auto text-sm text-muted-foreground">
            {t('ipPharmacy.worklist.cutoff', { time: formatTime(w.nextCutoffAt) })} ·{' '}
            {t('ipPharmacy.worklist.asOf', { time: formatTime(w.now) })}
          </p>
        )}
      </div>
      {list.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Lane title={t('ipPharmacy.lanes.stat')} count={w!.stat.length} icon={Timer} urgent>
            {w!.stat.map((o) => (
              <OrderRow key={o.order.id} o={o} stat />
            ))}
          </Lane>
          <Lane title={t('ipPharmacy.lanes.new')} count={w!.new.length} icon={ClipboardList}>
            {w!.new.map((o) => (
              <OrderRow key={o.order.id} o={o} />
            ))}
          </Lane>
          <Lane title={t('ipPharmacy.lanes.issues')} count={w!.issues.length} icon={PackageCheck}>
            {w!.issues.map((i) => (
              <IndentRow key={i.id} i={i} />
            ))}
          </Lane>
          <Lane title={t('ipPharmacy.lanes.cartFill')} count={w!.cartFill.length} icon={ShoppingCart}>
            {w!.cartFill.map((i) => (
              <IndentRow key={i.id} i={i} />
            ))}
          </Lane>
          <Lane title={t('ipPharmacy.lanes.floorStock')} count={w!.floorStock.length} icon={PackageCheck}>
            {w!.floorStock.map((i) => (
              <IndentRow key={i.id} i={i} />
            ))}
          </Lane>
        </div>
      )}
    </div>
  );
}

function Lane({
  title,
  count,
  icon: Icon,
  urgent,
  children,
}: {
  title: string;
  count: number;
  icon: typeof Timer;
  urgent?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={title}
      className={cn('rounded-lg border', urgent && count > 0 && 'border-red-300 bg-red-50/30')}
    >
      <h2 className="flex items-center gap-2 border-b px-4 py-2 font-semibold">
        <Icon className={cn('size-5', urgent && count > 0 ? 'text-red-700' : 'text-pharmacy')} aria-hidden />
        {title}
        <span className="ml-auto rounded-full bg-muted px-2 text-sm tabular-nums">{count}</span>
      </h2>
      {count === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t('ipPharmacy.lanes.empty')}</p>
      ) : (
        <ul className="divide-y">{children}</ul>
      )}
    </section>
  );
}

function OrderRow({ o, stat }: { o: PharmacyIpOrder; stat?: boolean }) {
  const { t } = useTranslation();
  const query = o.review?.status === 'QUERY';
  return (
    <li>
      <Link
        to={`/pharmacy/ip/admissions/${o.admission.id}?order=${o.order.id}`}
        className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 hover:bg-muted/50"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {o.order.drugName} {o.order.dose} {o.order.doseUnit} · {o.order.frequency}
          </span>
          <span className="block text-sm text-muted-foreground">
            {o.patient.name} · {o.admission.ipNo}
            {o.admission.ward && ` · ${o.admission.ward.name}`}
            {o.admission.bedCode && ` · ${o.admission.bedCode}`}
          </span>
        </span>
        {o.order.highRisk && <StatusBadge tone="danger">{t('ipPharmacy.highRisk')}</StatusBadge>}
        {o.order.warnings.length > 0 && (
          <AlertTriangle className="size-4 text-amber-600" aria-label={t('ipPharmacy.hasWarnings')} />
        )}
        {query ? (
          <StatusBadge tone="warning">{t('ipPharmacy.review.QUERY')}</StatusBadge>
        ) : o.review?.status === 'VERIFIED' ? (
          <StatusBadge tone="success">{t('ipPharmacy.review.VERIFIED')}</StatusBadge>
        ) : (
          <StatusBadge tone="neutral">{t('ipPharmacy.review.none')}</StatusBadge>
        )}
        {stat && <StatusBadge tone={statTone(o)}>{waitText(t, o.waitingMinutes)}</StatusBadge>}
      </Link>
    </li>
  );
}

function IndentRow({ i }: { i: PharmacyIndent }) {
  const { t } = useTranslation();
  return (
    <li>
      <Link
        to={`/pharmacy/indents/${i.id}`}
        className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 hover:bg-muted/50"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-mono text-sm font-medium">{i.indentNo}</span>
          <span className="block text-sm text-muted-foreground">
            {indentFor(i)} · {t('ipPharmacy.lines', { n: i.lines.length })}
          </span>
        </span>
        {i.priority !== 'ROUTINE' && (
          <StatusBadge tone={PRIORITY_TONE[i.priority] ?? 'neutral'}>
            {t(`ipPharmacy.priority.${i.priority}`)}
          </StatusBadge>
        )}
        <StatusBadge tone={i.discrepancy ? 'danger' : (INDENT_TONE[i.status] ?? 'neutral')}>
          {i.discrepancy ? t('ipPharmacy.discrepancy') : t(`ipPharmacy.status.${i.status}`)}
        </StatusBadge>
      </Link>
    </li>
  );
}
