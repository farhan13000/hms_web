import { BedDouble, Search } from 'lucide-react';
import { useDeferredValue, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useListBillingIpAccounts } from '@/api/generated/billing-ip/billing-ip';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Field, FieldLabel } from '@/components/ui/field';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate } from '@/lib/format';
import { ACCOUNT_TONE, matchesSearch } from './utils';

const STATUSES = ['OPEN', 'FINALISED', 'SETTLED'] as const;
type Status = (typeof STATUSES)[number];

/** /billing/ip: the inpatient billing desk, one row per stay (open accounts first). */
export function AccountsPage() {
  const { t } = useTranslation();
  const id = useId();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? 'OPEN') as Status | '';
  const list = useListBillingIpAccounts(status ? { status, limit: 200 } : { limit: 200 }, {
    query: { refetchInterval: 60_000 },
  });
  const [text, setText] = useState('');
  const search = useDeferredValue(text);
  const items = (list.data?.items ?? []).filter((a) => matchesSearch(a, search));

  return (
    <div className="space-y-4">
      <PageHeader title={t('ipBilling.desk.title')} description={t('ipBilling.desk.description')} />
      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-full sm:w-80">
          <FieldLabel htmlFor={`${id}-q`}>{t('ipBilling.desk.search')}</FieldLabel>
          <InputGroup className="h-11">
            <InputGroupAddon>
              <Search aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              id={`${id}-q`}
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('ipBilling.desk.searchHint')}
            />
          </InputGroup>
        </Field>
        <Field className="w-full sm:w-56">
          <FieldLabel htmlFor={`${id}-status`}>{t('ipBilling.desk.status')}</FieldLabel>
          <NativeSelect
            id={`${id}-status`}
            value={status}
            emptyLabel={t('ipBilling.desk.all')}
            onChange={(e) => setParams({ status: e.target.value }, { replace: true })}
            options={STATUSES.map((s) => [s, t(`ipBilling.status.${s}`)])}
          />
        </Field>
      </div>
      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={BedDouble} title={t('ipBilling.desk.none')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((a) => (
            <li key={a.id}>
              <Link
                to={`/billing/ip/${a.admission.id}`}
                className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 hover:bg-muted/50"
                aria-label={`${a.patient?.fullName ?? ''} ${a.admission.ipNo}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{a.patient?.fullName ?? '—'}</span>
                  <span className="block text-sm text-muted-foreground">
                    <span className="font-mono">{a.admission.ipNo}</span>
                    {a.admission.bed && ` · ${a.admission.bed.wardName} / ${a.admission.bed.code}`}
                    {` · ${formatDate(a.admission.admittedAt)}`}
                    {a.corporate && ` · ${a.corporate.name}`}
                  </span>
                </span>
                <StatusBadge tone={ACCOUNT_TONE[a.status]}>{t(`ipBilling.status.${a.status}`)}</StatusBadge>
                <span className="text-sm">
                  {t('ipBilling.summary.charges')} <Money paise={a.charges} className="font-medium" />
                </span>
                <span className="text-sm">
                  {t('ipBilling.summary.deposits')} <Money paise={a.deposits} className="font-medium" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
