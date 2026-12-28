import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { reinstateHrEmployee, suspendHrEmployee, useGetHrEmployee } from '@/api/generated/hr/hr';
import type { HrEmployee } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CredentialsTab, PrivilegesTab } from './CredentialsTab';
import { Standing } from './EmployeesPage';
import { DocumentsTab, HistoryTab, ProfileTab } from './ProfileTabs';
import { JoiningTab } from './JoiningTab';
import { ExitTab, LeaveTab } from './LeaveExitTabs';
import { Status } from './shared';
import { useHrAction } from './useHrAction';

/** /hr/employees/:id: one employee's whole record (spec W1, Employee 360). */
export function EmployeePage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const q = useGetHrEmployee(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <Employee e={q.data} key={q.data.id} t={t} />;
}

function Employee({ e, t }: { e: HrEmployee; t: ReturnType<typeof useTranslation>['t'] }) {
  const has = usePermissions();
  const { busy, run } = useHrAction();
  const [suspending, setSuspending] = useState(false);
  const [tab, setTab] = useState(e.status === 'OFFERED' ? 'joining' : 'profile');
  const active = !['EXITED', 'OFFERED'].includes(e.status);
  return (
    <div>
      <PageHeader
        title={e.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{e.empNo}</span>·<span>{e.designation}</span>
            {e.grade && <span>· {e.grade}</span>}
            {e.department && <span>· {e.department.name}</span>}·
            <span>
              {t('hr.employees.joined')} <DateText value={e.joinDate} />
            </span>
          </span>
        }
        actions={
          <Can permission="hr.employee.manage">
            {e.status === 'SUSPENDED' ? (
              <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => reinstateHrEmployee(e.id, {}), t('hr.employee.reinstated'))}>
                {t('hr.employee.reinstate')}
              </Button>
            ) : active ? (
              <Button variant="outline" className="min-h-11 text-destructive" onClick={() => setSuspending(true)}>
                {t('hr.employee.suspend')}
              </Button>
            ) : null}
          </Can>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Status value={e.status} />
        <StatusBadge tone="neutral">{t(`hr.category.${e.category}`)}</StatusBadge>
        <Standing employee={e} />
        {e.user ? (
          <StatusBadge tone={e.user.isActive ? 'success' : 'neutral'}>
            {t(e.user.isActive ? 'hr.employee.signInActive' : 'hr.employee.signInOff', { username: e.user.username })}
          </StatusBadge>
        ) : (
          <StatusBadge tone="warning">{t('hr.employee.noSignIn')}</StatusBadge>
        )}
        {e.roles.length > 0 && <span className="text-sm text-muted-foreground">{e.roles.join(', ')}</span>}
        {e.suspendReason && e.status === 'SUSPENDED' && (
          <span className="text-sm text-destructive">
            {t('hr.employee.suspendedFor')}: {e.suspendReason}
          </span>
        )}
        <Link to="/hr/employees" className="ml-auto text-sm underline-offset-4 hover:underline">
          {t('hr.employee.back')}
        </Link>
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 h-auto flex-wrap">
          <TabsTrigger value="profile">{t('hr.employee.tabs.profile')}</TabsTrigger>
          {e.status === 'OFFERED' && <TabsTrigger value="joining">{t('hr.employee.tabs.joining')}</TabsTrigger>}
          <TabsTrigger value="history">{t('hr.employee.tabs.history')}</TabsTrigger>
          <TabsTrigger value="credentials">
            {t('hr.employee.tabs.credentials')}
            {e.credentials.some((c) => c.state === 'EXPIRED' || c.state === 'EXPIRING') && (
              <span aria-hidden className="ml-1 size-2 rounded-full bg-destructive" />
            )}
          </TabsTrigger>
          <TabsTrigger value="privileges">{t('hr.employee.tabs.privileges')}</TabsTrigger>
          <TabsTrigger value="documents">{t('hr.employee.tabs.documents')}</TabsTrigger>
          {(has('hr.view') || has('hr.leave.approve')) && <TabsTrigger value="leave">{t('hr.employee.tabs.leave')}</TabsTrigger>}
          {e.status !== 'OFFERED' && <TabsTrigger value="exit">{t('hr.employee.tabs.exit')}</TabsTrigger>}
        </TabsList>
        <TabsContent value="profile">
          <ProfileTab e={e} />
        </TabsContent>
        {e.status === 'OFFERED' && (
          <TabsContent value="joining">
            <JoiningTab e={e} />
          </TabsContent>
        )}
        <TabsContent value="history">
          <HistoryTab e={e} />
        </TabsContent>
        <TabsContent value="credentials">
          <CredentialsTab e={e} />
        </TabsContent>
        <TabsContent value="privileges">
          <PrivilegesTab e={e} />
        </TabsContent>
        <TabsContent value="documents">
          <DocumentsTab e={e} />
        </TabsContent>
        <TabsContent value="leave">
          <LeaveTab e={e} />
        </TabsContent>
        <TabsContent value="exit">
          <ExitTab e={e} />
        </TabsContent>
      </Tabs>
      <ReasonDialog
        open={suspending}
        onOpenChange={setSuspending}
        title={t('hr.employee.suspendTitle', { name: e.name })}
        description={t('hr.employee.suspendText')}
        confirmLabel={t('hr.employee.suspend')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void run(() => suspendHrEmployee(e.id, { reason }), t('hr.employee.suspended')).then((r) => r && setSuspending(false))}
      />
    </div>
  );
}
