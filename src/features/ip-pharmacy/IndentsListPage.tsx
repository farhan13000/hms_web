import { PackageCheck } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { ListPharmacyIndentsParams } from '@/api/generated/model';
import { useListPharmacyIndents } from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { INDENT_TONE, indentFor, PRIORITY_TONE } from './utils';

const TYPES = ['PATIENT', 'CART_FILL', 'FLOOR_STOCK', 'CRASH_CART', 'TRANSFER'] as const;
const STATUSES = ['RAISED', 'PICKED', 'CHECKED', 'DISPATCHED', 'RECEIVED', 'PARTIAL', 'CANCELLED'] as const;

/** /pharmacy/indents: every issue, indent and transfer, filtered by type, status, "still open" or one admission. */
export function IndentsListPage() {
  const { t } = useTranslation();
  const id = useId();
  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const open = params.get('open') ?? 'true';
  const admissionId = params.get('admissionId') ?? '';
  const page = Number(params.get('page') ?? '1') || 1;
  const query: ListPharmacyIndentsParams = {
    page,
    pageSize: 50,
    ...(type ? { type: type as ListPharmacyIndentsParams['type'] } : {}),
    ...(status ? { status: status as ListPharmacyIndentsParams['status'] } : {}),
    ...(open === 'true' && !status ? { open: 'true' } : {}),
    ...(admissionId ? { admissionId } : {}),
  };
  const list = useListPharmacyIndents(query);
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete('page');
    setParams(next, { replace: true });
  };
  const items = list.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 50));

  return (
    <div className="space-y-4">
      <PageHeader title={t('ipPharmacy.indents.title')} description={t('ipPharmacy.indents.description')} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor={`${id}-type`}>{t('ipPharmacy.indents.type')}</FieldLabel>
          <NativeSelect
            id={`${id}-type`}
            value={type}
            emptyLabel={t('ipPharmacy.indents.allTypes')}
            onChange={(e) => set('type', e.target.value)}
            options={TYPES.map((x) => [x, t(`ipPharmacy.type.${x}`)])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-status`}>{t('ipPharmacy.indents.status')}</FieldLabel>
          <NativeSelect
            id={`${id}-status`}
            value={status}
            emptyLabel={t('ipPharmacy.indents.allStatuses')}
            onChange={(e) => set('status', e.target.value)}
            options={STATUSES.map((x) => [x, t(`ipPharmacy.status.${x}`)])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-open`}>{t('ipPharmacy.indents.show')}</FieldLabel>
          <NativeSelect
            id={`${id}-open`}
            value={open}
            disabled={!!status}
            onChange={(e) => set('open', e.target.value)}
            options={[
              ['true', t('ipPharmacy.indents.openOnly')],
              ['false', t('ipPharmacy.indents.all')],
            ]}
          />
        </Field>
      </div>
      {admissionId && (
        <p className="text-sm">
          {t('ipPharmacy.indents.forAdmission')}{' '}
          <button type="button" className="min-h-11 underline" onClick={() => set('admissionId', '')}>
            {t('ipPharmacy.indents.clearFilter')}
          </button>
        </p>
      )}
      {list.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={PackageCheck} title={t('ipPharmacy.indents.none')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                {(['no', 'type', 'for', 'raised', 'status'] as const).map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">
                    {t(`ipPharmacy.indents.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.id} className="hover:bg-muted/40">
                  <td className="px-3 py-2">
                    <Link
                      to={`/pharmacy/indents/${i.id}`}
                      className="inline-flex min-h-11 items-center font-mono underline"
                    >
                      {i.indentNo}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{t(`ipPharmacy.type.${i.type}`)}</td>
                  <td className="px-3 py-2">{indentFor(i)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDateTime(i.raisedAt)}</td>
                  <td className="space-x-1 px-3 py-2">
                    <StatusBadge tone={i.discrepancy ? 'danger' : (INDENT_TONE[i.status] ?? 'neutral')}>
                      {i.discrepancy ? t('ipPharmacy.discrepancy') : t(`ipPharmacy.status.${i.status}`)}
                    </StatusBadge>
                    {i.priority !== 'ROUTINE' && (
                      <StatusBadge tone={PRIORITY_TONE[i.priority] ?? 'neutral'}>
                        {t(`ipPharmacy.priority.${i.priority}`)}
                      </StatusBadge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="min-h-11"
            disabled={page <= 1}
            onClick={() => setParams((p) => (p.set('page', String(page - 1)), p), { replace: true })}
          >
            {t('table.previous')}
          </Button>
          <span className="text-sm">{t('table.page', { page, pages })}</span>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={page >= pages}
            onClick={() => setParams((p) => (p.set('page', String(page + 1)), p), { replace: true })}
          >
            {t('table.next')}
          </Button>
        </div>
      )}
    </div>
  );
}
