import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { runMaterialsReorder, useGetMaterialsReorder } from '@/api/generated/materials/materials';
import type { MaterialsReorderRunResult } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ListShell, MaterialsTabs, StoreSelect } from './shared';
import { useMatAction } from './useMatAction';

/**
 * /procurement/reorder: items at or below their reorder level, counting stock on hand, on open POs and on open PRs.
 * "Make requisition" turns the list into one auto-reorder PR for the main store.
 */
export function ReorderPage() {
  const { t } = useTranslation();
  const [storeId, setStoreId] = useState('');
  const q = useGetMaterialsReorder({ storeId: storeId || undefined });
  const { busy, run } = useMatAction();
  const [made, setMade] = useState<MaterialsReorderRunResult | null>(null);
  return (
    <div>
      <PageHeader
        title={t('materials.reorder.title')}
        description={t('materials.reorder.text')}
        actions={
          <Can permission="procurement.pr.create">
            <Button
              className="min-h-11"
              disabled={busy || !q.data?.length}
              onClick={() =>
                void run(() => runMaterialsReorder()).then((r) => {
                  if (r) setMade(r);
                })
              }
            >
              {t('materials.reorder.run')}
            </Button>
          </Can>
        }
      />
      <MaterialsTabs />
      {made && (
        <p role="status" className="mb-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
          {t('materials.reorder.made', { lines: made.lines, urgent: made.urgent })}{' '}
          <Link className="font-medium underline underline-offset-2" to={`/procurement/requisitions/${made.pr.id}`}>
            {made.pr.prNo}
          </Link>
        </p>
      )}
      <div className="mb-3 w-64">
        <StoreSelect label={t('materials.indent.store')} value={storeId} onChange={setStoreId} allowEmpty={t('materials.reorder.mainStore')} />
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('materials.reorder.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.common.item')}</TableHead>
              <TableHead>VED</TableHead>
              <TableHead className="text-right">{t('materials.reorder.onHand')}</TableHead>
              <TableHead className="text-right">{t('materials.reorder.onOrder')}</TableHead>
              <TableHead className="text-right">{t('materials.reorder.onPr')}</TableHead>
              <TableHead className="text-right">{t('materials.items.levels')}</TableHead>
              <TableHead className="text-right">{t('materials.reorder.suggest')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.map((r) => (
              <TableRow key={r.item.id}>
                <TableCell>
                  {r.item.name} <span className="font-mono text-xs text-muted-foreground">{r.item.code}</span>
                  {r.urgent && <span className="ml-2 text-xs font-semibold text-red-700">{t('materials.reorder.belowSafety')}</span>}
                </TableCell>
                <TableCell>{r.item.ved ?? '—'}</TableCell>
                <TableCell className="text-right">{r.onHand}</TableCell>
                <TableCell className="text-right">{r.onOrder}</TableCell>
                <TableCell className="text-right">{r.onOpenPr}</TableCell>
                <TableCell className="text-right">
                  {r.reorderLevel} / {r.maxLevel}
                </TableCell>
                <TableCell className="text-right font-semibold">
                  {r.suggestQty} {r.item.unit}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ListShell>
    </div>
  );
}
