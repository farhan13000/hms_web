import { ClipboardList, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useListIpdAdmissionRequests } from '@/api/generated/ipd/ipd';
import type { IpdAdmissionDetail, IpdAdmissionRequest } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { AdmittedDialog } from './AdmissionSlip';
import { AdmitPanel, PriorityBadge } from './AdmitPanel';
import { IpdTabs } from './IpdTabs';
import { RequestForm } from './RequestForm';
import { elapsed, POLL_MS } from './utils';

/**
 * W3 admission desk: the waitlist in order (emergency first, then the longest wait) on the left; a new request or
 * the chosen request's bed choice and admit form on the right. "Admit here" on the bed board opens this page with
 * that bed chosen.
 */
export function AdmissionDeskPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const canRequest = usePermission('ipd.request.create');
  const requests = useListIpdAdmissionRequests({ status: 'OPEN' }, { query: { refetchInterval: POLL_MS } });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [admitted, setAdmitted] = useState<IpdAdmissionDetail | null>(null);
  const selected = requests.data?.items.find((r) => r.id === selectedId) ?? null;

  const select = (r: IpdAdmissionRequest) => {
    setCreating(false);
    setSelectedId(r.id);
  };

  return (
    <>
      <PageHeader
        title={t('ipd.desk.title')}
        description={t('ipd.desk.description')}
        actions={
          canRequest && (
            <Button className="min-h-11" onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {t('ipd.desk.newRequest')}
            </Button>
          )
        }
      />
      <IpdTabs />
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <section aria-label={t('ipd.desk.waitlist')} className="space-y-2">
          <h2 className="font-semibold">
            {t('ipd.desk.waitlist')} {requests.data && `(${requests.data.items.length})`}
          </h2>
          {requests.isError ? (
            <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
          ) : !requests.data ? (
            <Skeleton className="h-40 w-full" />
          ) : requests.data.items.length === 0 ? (
            <EmptyState icon={ClipboardList} title={t('ipd.desk.emptyTitle')} description={t('ipd.desk.emptyText')} />
          ) : (
            <ul className="divide-y rounded-lg border">
              {requests.data.items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => select(r)}
                    aria-current={r.id === selectedId}
                    className={cn(
                      'flex min-h-11 w-full flex-col gap-0.5 px-3 py-2 text-left text-sm hover:bg-muted',
                      r.id === selectedId && 'bg-muted',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <PriorityBadge priority={r.priority} />
                      <span className="font-medium">{r.patient.fullName}</span>
                    </span>
                    <span className="text-muted-foreground">
                      {t(`ipd.category.${r.bedCategory}`)} · {r.doctor.name} ·{' '}
                      <span className={cn(r.priority === 'EMERGENCY' && 'font-semibold text-red-700')}>
                        {t('ipd.desk.waiting', { time: elapsed(t, r.waitingMinutes) })}
                      </span>
                    </span>
                    {r.reservation && (
                      <span className="text-violet-800">{t('ipd.desk.reserved', { bed: r.reservation.bedCode })}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div>
          {creating ? (
            <RequestForm
              onCreated={(r) => {
                setCreating(false);
                setSelectedId(r.id);
              }}
              onCancel={() => setCreating(false)}
            />
          ) : selected ? (
            <AdmitPanel
              key={selected.id}
              request={selected}
              initialBedId={params.get('bedId') ?? undefined}
              onAdmitted={(a) => {
                setAdmitted(a);
                setSelectedId(null);
              }}
              onClosed={() => setSelectedId(null)}
            />
          ) : (
            <EmptyState
              icon={ClipboardList}
              title={t('ipd.desk.pickTitle')}
              description={t(params.get('bedId') ? 'ipd.desk.pickForBed' : 'ipd.desk.pickText')}
            />
          )}
        </div>
      </div>
      <AdmittedDialog admission={admitted} onClose={() => setAdmitted(null)} />
    </>
  );
}
