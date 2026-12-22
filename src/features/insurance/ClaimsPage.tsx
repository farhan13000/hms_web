import { FileStack } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useListClaims, useListInsurancePayers } from '@/api/generated/insurance/insurance';
import type { ListClaimsStatus } from '@/api/generated/model';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate } from '@/lib/format';
import { InsuranceNav } from './InsuranceNav';
import { CLAIM_TONE, matches } from './utils';

const STATUSES: ListClaimsStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'QUERY',
  'SHORT_PAID',
  'REJECTED',
  'APPEALED',
  'SETTLED',
  'WRITTEN_OFF',
  'RECOVERED',
  'CANCELLED',
];

/** /billing/insurance/claims: every claim, newest first; "still owed" by default (spec W8 work queue). */
export function ClaimsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const payerId = params.get('payerId') ?? '';
  const status = (params.get('status') ?? '') as ListClaimsStatus | '';
  const open = params.get('open') !== 'false';
  const [search, setSearch] = useState('');
  const payers = useListInsurancePayers();
  const list = useListClaims({
    ...(status ? { status } : open ? { open: 'true' } : {}),
    ...(payerId ? { payerId } : {}),
    limit: 200,
  });
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const items = (list.data ?? []).filter((c) =>
    matches([c.claimNo, c.patient?.fullName, c.patient?.uhid, c.invoiceNo, c.payerRef], search),
  );
  return (
    <div className="space-y-4">
      <PageHeader title={t('insurance.claims.title')} description={t('insurance.claims.description')} />
      <InsuranceNav />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          autoFocus
          className="h-11 max-w-sm"
          aria-label={t('insurance.claims.search')}
          placeholder={t('insurance.claims.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <NativeSelect
          aria-label={t('insurance.board.payer')}
          className="max-w-xs"
          value={payerId}
          onChange={(e) => set('payerId', e.target.value)}
          emptyLabel={t('insurance.board.allPayers')}
          options={(payers.data ?? []).filter((p) => p.type !== 'TPA').map((p) => [p.id, p.name])}
        />
        <NativeSelect
          aria-label={t('insurance.claims.status')}
          className="max-w-xs"
          value={status}
          onChange={(e) => set('status', e.target.value)}
          emptyLabel={t('insurance.claims.anyStatus')}
          options={STATUSES.map((s) => [s, t(`insurance.claimStatus.${s}`)])}
        />
        {!status && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={open}
              onChange={(e) => set('open', e.target.checked ? '' : 'false')}
            />
            {t('insurance.claims.openOnly')}
          </label>
        )}
      </div>
      {list.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={FileStack} title={t('insurance.claims.none')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <Link
                to={`/billing/insurance/claims/${c.id}`}
                className="min-h-11 content-center font-mono underline"
              >
                {c.claimNo}
              </Link>
              <StatusBadge tone={CLAIM_TONE[c.status]}>{t(`insurance.claimStatus.${c.status}`)}</StatusBadge>
              {c.overdue && <StatusBadge tone="danger">{t('insurance.claims.late')}</StatusBadge>}
              <span className="min-w-40 flex-1">
                {c.patient?.fullName ?? t('ipBilling.unknownPatient')}
                <span className="block text-xs text-muted-foreground">
                  {c.payer.name} · {c.invoiceNo} ·{' '}
                  {c.submittedAt
                    ? t('insurance.claims.sentOn', { date: formatDate(c.submittedAt) })
                    : t('insurance.claims.sendBy', { date: formatDate(c.dueBy) })}
                </span>
              </span>
              <span className="text-right text-sm">
                <Money paise={c.outstanding} className="font-medium" />
                <span className="block text-xs text-muted-foreground">
                  {t('insurance.claim.expected')} <Money paise={c.expected} />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
