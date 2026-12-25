import { Check, FileText, Gavel, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { decideRequisition, useGetRequisition } from '@/api/generated/materials/materials';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MaterialsTabs, Status } from './shared';
import { useMatAction } from './useMatAction';
import { canDecide, myApprovalLevel } from './utils';

/** One PR: lines with route, the level it needs, approve / reject, and the next step (PO or RFQ). */
export function RequisitionPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const has = usePermissions();
  const me = useAuthStore((s) => s.user);
  const q = useGetRequisition(id);
  const { busy, run } = useMatAction();
  const [rejecting, setRejecting] = useState(false);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const pr = q.data;
  const level = myApprovalLevel(has);
  const mine = pr.requestedBy?.id === me?.id;
  const decidable = pr.status === 'SUBMITTED' && canDecide({ required: pr.required, raisedById: pr.requestedBy?.id }, { id: me?.id ?? '', level });
  const open = pr.lines.filter((l) => l.orderedQty < l.qty);
  const rfqLines = open.filter((l) => l.route === 'RFQ' || l.route === 'TENDER');
  return (
    <div>
      <PageHeader
        title={t('materials.pr.titleOne', { no: pr.prNo })}
        description={pr.justification ?? undefined}
        actions={<Status value={pr.status} />}
      />
      <MaterialsTabs />
      <dl className="mb-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{t('materials.pr.raisedBy')}</dt>
          <dd>
            {pr.requestedBy?.name ?? '—'} · <DateText value={pr.createdAt} withTime />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.pr.value')}</dt>
          <dd className="font-semibold">
            <Money paise={pr.estValue} />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.pr.level')}</dt>
          <dd>{t('materials.pr.levelText', { level: pr.required.level, label: pr.required.label })}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.pr.decided')}</dt>
          <dd>
            {pr.decidedBy ? (
              <>
                {pr.decidedBy.name} · <DateText value={pr.decidedAt} withTime />
              </>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>
      {pr.decisionReason && <p className="mb-4 rounded-md bg-muted p-3 text-sm">{pr.decisionReason}</p>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('materials.common.item')}</TableHead>
            <TableHead className="text-right">{t('materials.common.qty')}</TableHead>
            <TableHead className="text-right">{t('materials.pr.estRate')}</TableHead>
            <TableHead className="text-right">{t('materials.pr.value')}</TableHead>
            <TableHead>{t('materials.pr.route')}</TableHead>
            <TableHead className="text-right">{t('materials.pr.ordered')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pr.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>
                {l.item.name} <span className="font-mono text-xs text-muted-foreground">{l.item.code}</span>
              </TableCell>
              <TableCell className="text-right">
                {l.qty} {l.item.unit}
              </TableCell>
              <TableCell className="text-right">
                <Money paise={l.estRate} />
              </TableCell>
              <TableCell className="text-right">
                <Money paise={l.estValue} />
              </TableCell>
              <TableCell>{t(`materials.route.${l.route}`)}</TableCell>
              <TableCell className="text-right">{l.orderedQty}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="mt-4 flex flex-wrap gap-2">
        {pr.status === 'SUBMITTED' && level > 0 && !decidable && (
          <p className="text-sm text-muted-foreground" role="note">
            {mine ? t('materials.pr.notYours') : t('materials.pr.aboveYou', { level: pr.required.level })}
          </p>
        )}
        {decidable && (
          <>
            <Button
              className="min-h-11"
              disabled={busy}
              onClick={() => void run(() => decideRequisition(pr.id, { decision: 'APPROVE' }), t('materials.pr.approved'))}
            >
              <Check aria-hidden />
              {t('materials.common.approve')}
            </Button>
            <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => setRejecting(true)}>
              <X aria-hidden />
              {t('materials.common.reject')}
            </Button>
          </>
        )}
        {pr.status === 'APPROVED' && open.length > 0 && (
          <>
            <Can permission="procurement.po.create">
              <Button asChild className="min-h-11">
                <Link to={`/procurement/pos/new?prId=${pr.id}`}>
                  <FileText aria-hidden />
                  {t('materials.pr.makePo')}
                </Link>
              </Button>
            </Can>
            {rfqLines.length > 0 && (
              <Can permission="procurement.rfq.manage">
                <Button asChild variant="outline" className="min-h-11">
                  <Link to={`/procurement/rfqs/new?prId=${pr.id}`}>
                    <Gavel aria-hidden />
                    {t('materials.pr.makeRfq')}
                  </Link>
                </Button>
              </Can>
            )}
          </>
        )}
      </div>
      <ReasonDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('materials.pr.rejectTitle', { no: pr.prNo })}
        confirmLabel={t('materials.common.reject')}
        pending={busy}
        onConfirm={(reason) => {
          setRejecting(false);
          void run(() => decideRequisition(pr.id, { decision: 'REJECT', reason }), t('materials.pr.rejected'));
        }}
      />
    </div>
  );
}
