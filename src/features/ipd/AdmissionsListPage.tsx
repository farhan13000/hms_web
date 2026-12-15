import { BedDouble } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListIpdAdmissions, useListIpdWards } from '@/api/generated/ipd/ipd';
import type { ListIpdAdmissionsStatus } from '@/api/generated/model';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';
import { IpdTabs } from './IpdTabs';
import { ADMISSION_TONE } from './utils';

const STATUSES = ['ACTIVE', 'ADMITTED', 'DISCHARGE_ADVISED', 'DISCHARGED', 'CANCELLED'] as const;
const PAGE_SIZE = 50;

/** Who is admitted (or was): filter by status, ward or IP number; a row opens the admission. */
export function AdmissionsListPage() {
  const { t } = useTranslation();
  const id = useId();
  const [status, setStatus] = useState<ListIpdAdmissionsStatus>('ACTIVE');
  const [wardId, setWardId] = useState('');
  const [ipNo, setIpNo] = useState('');
  const [page, setPage] = useState(1);
  const wards = useListIpdWards({ includeInactive: 'false' });
  const query = useListIpdAdmissions({
    status,
    ...(wardId ? { wardId } : {}),
    ...(ipNo.trim() ? { ipNo: ipNo.trim() } : {}),
    page,
    pageSize: PAGE_SIZE,
  });
  const pages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader title={t('ipd.list.title')} description={t('ipd.list.description')} />
      <IpdTabs />
      <div className="grid gap-3 pb-4 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor={`${id}-status`}>{t('ipd.list.status')}</FieldLabel>
          <NativeSelect
            id={`${id}-status`}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ListIpdAdmissionsStatus);
              setPage(1);
            }}
            options={STATUSES.map((s) => [s, t(`ipd.admissionStatus.${s}`)])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-ward`}>{t('ipd.board.ward')}</FieldLabel>
          <NativeSelect
            id={`${id}-ward`}
            value={wardId}
            emptyLabel={t('ipd.board.all')}
            onChange={(e) => {
              setWardId(e.target.value);
              setPage(1);
            }}
            options={(wards.data?.items ?? []).map((w) => [w.id, `${w.code} · ${w.name}`])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-ipno`}>{t('ipd.list.ipNo')}</FieldLabel>
          <Input
            id={`${id}-ipno`}
            className="h-11"
            value={ipNo}
            autoFocus
            placeholder="IP/2026-27/000001"
            onChange={(e) => {
              setIpNo(e.target.value);
              setPage(1);
            }}
          />
        </Field>
      </div>
      {query.isPending ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={BedDouble} title={t('ipd.list.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-2">{t('ipd.list.ipNo')}</th>
                  <th className="p-2">{t('ipd.list.patient')}</th>
                  <th className="p-2">{t('ipd.adm.bed')}</th>
                  <th className="p-2">{t('ipd.adm.doctor')}</th>
                  <th className="p-2">{t('ipd.adm.admittedAt')}</th>
                  <th className="p-2">{t('ipd.adm.eddLabel')}</th>
                  <th className="p-2">{t('ipd.list.status')}</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="p-2">
                      <Link to={`/ipd/admissions/${a.id}`} className="inline-flex min-h-11 items-center font-mono underline">
                        {a.ipNo}
                      </Link>
                    </td>
                    <td className="p-2">
                      {a.patient.fullName}
                      <span className="block text-xs text-muted-foreground">{a.patient.uhid}</span>
                    </td>
                    <td className="p-2">{a.bed ? `${a.bed.ward.name} · ${a.bed.code}` : '—'}</td>
                    <td className="p-2">{a.doctor.name}</td>
                    <td className="p-2">{formatDateTime(a.admittedAt)}</td>
                    <td className="p-2">{a.expectedDischargeDate ? formatDate(a.expectedDischargeDate) : '—'}</td>
                    <td className="p-2">
                      <StatusBadge tone={ADMISSION_TONE[a.status] ?? 'neutral'}>
                        {t(`ipd.admissionStatus.${a.status}`)}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 pt-3">
              <Button variant="outline" className="min-h-11" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                {t('table.previous')}
              </Button>
              <span className="text-sm">{t('table.page', { page, pages })}</span>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t('table.next')}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
