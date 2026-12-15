import { LogOut } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useGetIpdAdmission, useListIpdDischarges, useListIpdWards } from '@/api/generated/ipd/ipd';
import type { IpdDischargeCockpitItemsItem } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { DischargeDialog } from './DischargeDialog';
import { IpdTabs } from './IpdTabs';
import { elapsed, POLL_MS } from './utils';

const ITEMS = ['SUMMARY', 'NURSING', 'PHARMACY', 'REPORTS', 'BILLING', 'TPA'] as const;
const CELL: Record<string, string> = {
  DONE: 'bg-emerald-100 text-emerald-900',
  NA: 'bg-muted text-muted-foreground',
  PENDING: 'bg-amber-100 text-amber-900',
};

/**
 * Discharge cockpit (W7): every advised patient with the clearance grid. Oldest advice first (the API sorts);
 * the oldest is highlighted. "Discharge" stays locked until every mandatory item is cleared.
 */
export function DischargesPage() {
  const { t } = useTranslation();
  const id = useId();
  const [wardId, setWardId] = useState('');
  const [discharging, setDischarging] = useState<string | null>(null);
  const canDischarge = usePermission('ipd.discharge');
  const wards = useListIpdWards({ includeInactive: 'false' });
  const query = useListIpdDischarges(wardId ? { wardId } : {}, { query: { refetchInterval: POLL_MS } });

  return (
    <>
      <PageHeader title={t('ipd.cockpit.title')} description={t('ipd.cockpit.description')} />
      <IpdTabs />
      <Field className="max-w-sm pb-4">
        <FieldLabel htmlFor={`${id}-ward`}>{t('ipd.board.ward')}</FieldLabel>
        <NativeSelect
          id={`${id}-ward`}
          value={wardId}
          emptyLabel={t('ipd.board.all')}
          onChange={(e) => setWardId(e.target.value)}
          options={(wards.data?.items ?? []).map((w) => [w.id, `${w.code} · ${w.name}`])}
        />
      </Field>
      {query.isPending ? (
        <Skeleton className="h-48" aria-busy="true" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={LogOut} title={t('ipd.cockpit.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="p-2">{t('ipd.list.patient')}</th>
                <th className="p-2">{t('ipd.adm.bed')}</th>
                <th className="p-2">{t('ipd.cockpit.advised')}</th>
                {ITEMS.map((i) => (
                  <th key={i} className="p-2 text-center">
                    {t(`ipd.checklist.${i}`)}
                  </th>
                ))}
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((a, index) => (
                <CockpitRow
                  key={a.id}
                  a={a}
                  oldest={index === 0}
                  canDischarge={canDischarge}
                  onDischarge={() => setDischarging(a.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {discharging && <DischargeFor id={discharging} onClose={() => setDischarging(null)} />}
    </>
  );
}

function CockpitRow({
  a,
  oldest,
  canDischarge,
  onDischarge,
}: {
  a: IpdDischargeCockpitItemsItem;
  oldest: boolean;
  canDischarge: boolean;
  onDischarge: () => void;
}) {
  const { t } = useTranslation();
  const byItem = new Map(a.checklist.map((c) => [c.item, c]));
  return (
    <tr className={cn('border-t', oldest && 'bg-amber-50')} data-testid={`cockpit-${a.ipNo}`}>
      <td className="p-2">
        <Link to={`/ipd/admissions/${a.id}`} className="inline-flex min-h-11 flex-col justify-center underline">
          {a.patient.fullName}
          <span className="font-mono text-xs">{a.ipNo}</span>
        </Link>
      </td>
      <td className="p-2">{a.bed ? `${a.bed.ward.name} · ${a.bed.code}` : '—'}</td>
      <td className="p-2">
        {elapsed(t, a.advisedMinutesAgo)}
        {oldest && <span className="block text-xs font-semibold text-amber-900">{t('ipd.cockpit.oldest')}</span>}
      </td>
      {ITEMS.map((i) => {
        const c = byItem.get(i);
        return (
          <td key={i} className="p-1 text-center">
            {c ? (
              <span className={cn('inline-block rounded px-2 py-1 text-xs', CELL[c.status])}>
                {t(`ipd.checkStatus.${c.status}`)}
              </span>
            ) : (
              '—'
            )}
          </td>
        );
      })}
      <td className="p-2 text-right">
        {canDischarge && (
          <Button
            className="min-h-11"
            disabled={a.pendingMandatory > 0}
            title={a.pendingMandatory > 0 ? t('ipd.checklist.pending', { count: a.pendingMandatory }) : undefined}
            onClick={onDischarge}
          >
            {t('ipd.adm.discharge')}
          </Button>
        )}
      </td>
    </tr>
  );
}

/** The discharge dialog needs the full admission (documents, status); load it for the chosen row. */
function DischargeFor({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useGetIpdAdmission(id);
  if (!query.data) return null;
  return <DischargeDialog admission={query.data} open onOpenChange={(o) => !o && onClose()} />;
}
