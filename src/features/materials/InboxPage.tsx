import { useTranslation } from 'react-i18next';
import { Link, Navigate } from 'react-router';
import { useListPurchaseOrders, useListRequisitions } from '@/api/generated/materials/materials';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ListShell, MaterialsTabs } from './shared';
import { canDecide, myApprovalLevel } from './utils';

/**
 * /procurement: the approver's inbox. PRs waiting within my level and not raised by me, and draft POs (the PO
 * page says whether my level is enough; the API checks every decision).
 */
export function InboxPage() {
  const { t } = useTranslation();
  const has = usePermissions();
  const me = useAuthStore((s) => s.user);
  const level = myApprovalLevel(has);
  const prs = useListRequisitions({ status: 'SUBMITTED', pageSize: 100 });
  const pos = useListPurchaseOrders({ status: 'DRAFT', pageSize: 100 });
  const mine = (prs.data?.items ?? []).filter((p) =>
    canDecide({ required: p.required, raisedById: p.requestedBy?.id }, { id: me?.id ?? '', level }),
  );
  if (level === 0) return <Navigate to="/procurement/requisitions" replace />;
  return (
    <div>
      <PageHeader title={t('materials.inbox.title')} description={t('materials.inbox.text', { level })} />
      <MaterialsTabs />
      <section aria-labelledby="inbox-prs" className="mb-8">
        <h2 id="inbox-prs" className="mb-2 text-lg font-semibold">
          {t('materials.inbox.prs', { count: mine.length })}
        </h2>
        <ListShell
          isLoading={prs.isLoading}
          error={prs.error}
          onRetry={() => void prs.refetch()}
          count={mine.length}
          empty={t('materials.inbox.noPrs')}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('materials.pr.no')}</TableHead>
                <TableHead>{t('materials.pr.raisedBy')}</TableHead>
                <TableHead className="text-right">{t('materials.pr.value')}</TableHead>
                <TableHead>{t('materials.pr.level')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mine.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link className="font-mono underline underline-offset-2" to={`/procurement/requisitions/${p.id}`}>
                      {p.prNo}
                    </Link>
                    {p.urgency === 'URGENT' && <span className="ml-2 text-xs font-semibold text-red-700">{t('materials.pr.urgent')}</span>}
                  </TableCell>
                  <TableCell>
                    {p.requestedBy?.name ?? '—'} · <DateText value={p.createdAt} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money paise={p.estValue} />
                  </TableCell>
                  <TableCell>{p.required.label}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ListShell>
      </section>
      <section aria-labelledby="inbox-pos">
        <h2 id="inbox-pos" className="mb-2 text-lg font-semibold">
          {t('materials.inbox.pos', { count: pos.data?.items.length ?? 0 })}
        </h2>
        <ListShell
          isLoading={pos.isLoading}
          error={pos.error}
          onRetry={() => void pos.refetch()}
          count={pos.data?.items.length}
          empty={t('materials.inbox.noPos')}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('materials.po.no')}</TableHead>
                <TableHead>{t('materials.po.vendor')}</TableHead>
                <TableHead className="text-right">{t('materials.po.total')}</TableHead>
                <TableHead>{t('materials.common.date')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pos.data?.items.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link className="font-mono underline underline-offset-2" to={`/procurement/pos/${p.id}`}>
                      {p.poNo}
                    </Link>
                    {p.version > 1 && <span className="ml-2 text-xs text-muted-foreground">v{p.version}</span>}
                  </TableCell>
                  <TableCell>{p.vendor.name}</TableCell>
                  <TableCell className="text-right">
                    <Money paise={p.total} />
                  </TableCell>
                  <TableCell>
                    <DateText value={p.createdAt} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ListShell>
      </section>
    </div>
  );
}
