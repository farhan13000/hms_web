import { keepPreviousData } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { runHrDaily, useListHrExits, useListHrExpiringCredentials, useListHrPrivileges } from '@/api/generated/hr/hr';
import type { ListHrExitsStatus, ListHrPrivilegesStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Expiry, PrivilegeTable } from './CredentialsTab';
import { AnyOf, HrTabs, ListShell, NativeSelect, Pager, Status } from './shared';
import { useHrAction } from './useHrAction';

/** /hr/credentials: lapsed and soon-lapsing registrations and certificates (spec W8, F4). */
export function CredentialsPage() {
  const { t } = useTranslation();
  const [days, setDays] = useState('90');
  const q = useListHrExpiringCredentials({ days: Number(days) });
  const { busy, run } = useHrAction();
  return (
    <div>
      <PageHeader
        title={t('hr.expiring.title')}
        description={t('hr.expiring.text')}
        actions={
          <Can permission="hr.credential.manage">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() =>
                void run(() => runHrDaily()).then((r) => {
                  if (r) toast.success(t('hr.expiring.dailyDone', { ...r }));
                })
              }
            >
              <RefreshCw aria-hidden />
              {t('hr.expiring.runDaily')}
            </Button>
          </Can>
        }
      />
      <HrTabs />
      <NativeSelect className="mb-3 w-52" label={t('hr.expiring.within')} value={days} onChange={setDays}>
        {['7', '30', '60', '90', '180'].map((d) => (
          <option key={d} value={d}>
            {t('hr.expiring.days', { count: Number(d) })}
          </option>
        ))}
      </NativeSelect>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('hr.expiring.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.employees.name')}</TableHead>
              <TableHead>{t('hr.credentials.type')}</TableHead>
              <TableHead>{t('hr.credentials.number')}</TableHead>
              <TableHead>{t('hr.credentials.validTill')}</TableHead>
              <TableHead>{t('hr.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link className="font-medium underline-offset-4 hover:underline" to={`/hr/employees/${c.employee.id}`}>
                    {c.employee.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {c.employee.empNo} · {t(`hr.category.${c.employee.category}`)}
                  </div>
                </TableCell>
                <TableCell>
                  {t(`hr.credentialType.${c.type}`)}
                  {c.hardStop && <div className="text-xs text-destructive">{t('hr.credentials.hardStop')}</div>}
                </TableCell>
                <TableCell className="font-mono text-xs">{c.number}</TableCell>
                <TableCell>
                  <Expiry c={c} />
                </TableCell>
                <TableCell>
                  <Status value={c.state} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ListShell>
    </div>
  );
}

const PRIV_STATUSES = ['REQUESTED', 'ACTIVE', 'SUSPENDED', 'REVOKED', 'REJECTED'] as const;

/** /hr/privileges: the credentialing committee's queue (spec F3). */
export function PrivilegesPage() {
  return (
    <AnyOf permissions={['hr.view', 'hr.privilege.approve']}>
      <PrivilegesScreen />
    </AnyOf>
  );
}

function PrivilegesScreen() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<string>('REQUESTED');
  const [page, setPage] = useState(1);
  const q = useListHrPrivileges(
    { status: (status || undefined) as ListHrPrivilegesStatus | undefined, page, pageSize: 20 },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader title={t('hr.privileges.title')} description={t('hr.privileges.text')} />
      <HrTabs />
      <NativeSelect
        className="mb-3 w-52"
        label={t('hr.common.status')}
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      >
        <option value="">{t('hr.common.allStatuses')}</option>
        {PRIV_STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`hr.status.${s}`)}
          </option>
        ))}
      </NativeSelect>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('hr.privileges.queueEmpty')}>
        <PrivilegeTable rows={q.data?.items ?? []} showEmployee />
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
    </div>
  );
}

const EXIT_STATUSES = ['INITIATED', 'COMPLETED', 'WITHDRAWN'] as const;

/** /hr/exits: people leaving, with clearance progress. */
export function ExitsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<string>('INITIATED');
  const [page, setPage] = useState(1);
  const q = useListHrExits(
    { status: (status || undefined) as ListHrExitsStatus | undefined, page, pageSize: 20 },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader title={t('hr.exits.title')} description={t('hr.exits.text')} />
      <HrTabs />
      <NativeSelect
        className="mb-3 w-52"
        label={t('hr.common.status')}
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      >
        <option value="">{t('hr.common.allStatuses')}</option>
        {EXIT_STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`hr.status.${s}`)}
          </option>
        ))}
      </NativeSelect>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('hr.exits.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.employees.name')}</TableHead>
              <TableHead>{t('hr.exit.type')}</TableHead>
              <TableHead>{t('hr.exit.notice')}</TableHead>
              <TableHead>{t('hr.exit.lastDay')}</TableHead>
              <TableHead>{t('hr.exits.clearance')}</TableHead>
              <TableHead>{t('hr.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((x) => (
              <TableRow key={x.id}>
                <TableCell>
                  <Link className="font-medium underline-offset-4 hover:underline" to={`/hr/employees/${x.employee.id}`}>
                    {x.employee.name}
                  </Link>
                  <div className="font-mono text-xs text-muted-foreground">{x.employee.empNo}</div>
                </TableCell>
                <TableCell>{t(`hr.exitType.${x.type}`)}</TableCell>
                <TableCell>
                  <DateText value={x.noticeDate} />
                </TableCell>
                <TableCell>
                  <DateText value={x.lastWorkingDay} />
                </TableCell>
                <TableCell className="tabular-nums">
                  {x.clearance.length - x.clearancePending}/{x.clearance.length}
                </TableCell>
                <TableCell>
                  <Status value={x.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
    </div>
  );
}
