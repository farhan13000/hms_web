import { ArrowLeftRight } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListIpdTransfers, useListIpdWards } from '@/api/generated/ipd/ipd';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { IpdTabs } from './IpdTabs';
import { TransferActions, TransferRow } from './TransferDialogs';
import { POLL_MS } from './utils';

/** Open transfers (requested / accepted), newest urgent first from the API; the receiving ward accepts here. */
export function TransfersPage() {
  const { t } = useTranslation();
  const id = useId();
  const [toWardId, setToWardId] = useState('');
  const wards = useListIpdWards({ includeInactive: 'false' });
  const query = useListIpdTransfers(toWardId ? { toWardId } : {}, { query: { refetchInterval: POLL_MS } });
  const acceptance = new Map((wards.data?.items ?? []).map((w) => [w.id, w.acceptanceRequired]));

  return (
    <>
      <PageHeader title={t('ipd.transfer.pageTitle')} description={t('ipd.transfer.pageText')} />
      <IpdTabs />
      <Field className="max-w-sm pb-4">
        <FieldLabel htmlFor={`${id}-ward`}>{t('ipd.transfer.toWard')}</FieldLabel>
        <NativeSelect
          id={`${id}-ward`}
          value={toWardId}
          emptyLabel={t('ipd.board.all')}
          onChange={(e) => setToWardId(e.target.value)}
          options={(wards.data?.items ?? []).map((w) => [w.id, `${w.code} · ${w.name}`])}
        />
      </Field>
      {query.isPending ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={ArrowLeftRight} title={t('ipd.transfer.empty')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {query.data.items.map((tr) => (
            <li key={tr.id} className="flex flex-wrap items-center gap-2 p-3" data-testid={`transfer-${tr.transferNo}`}>
              <div className="min-w-0 flex-1">
                <TransferRow transfer={tr} />
                <Link to={`/ipd/admissions/${tr.admissionId}`} className="inline-flex min-h-11 items-center text-sm underline">
                  {t('ipd.transfer.openAdmission')}
                </Link>
              </div>
              <TransferActions transfer={tr} acceptanceRequired={acceptance.get(tr.toWard.id)} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
