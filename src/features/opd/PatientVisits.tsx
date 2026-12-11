import { CalendarPlus, Stethoscope } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListOpdVisits } from '@/api/generated/opd/opd';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { showDate, visitTone } from './utils';

/** The Visits tab on the patient profile: OPD visits, newest first. */
export function PatientVisits({ patientId }: { patientId: string }) {
  const { t } = useTranslation();
  const visits = useListOpdVisits({ patientId, limit: 50 });
  const book = (
    <Can permission="opd.register">
      <Button asChild className="min-h-11">
        <Link to={`/opd?patientId=${patientId}`}>
          <CalendarPlus aria-hidden />
          {t('opd.visits.book')}
        </Link>
      </Button>
    </Can>
  );
  if (visits.isLoading) return <Skeleton className="h-32 w-full" />;
  if (visits.isError) return <ErrorState error={visits.error} onRetry={() => void visits.refetch()} />;
  if (!visits.data?.items.length)
    return <EmptyState icon={Stethoscope} title={t('patients.profile.noVisits')} action={book} />;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{book}</div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('opd.visits.date')}</TableHead>
            <TableHead>{t('opd.visits.token')}</TableHead>
            <TableHead>{t('opd.doctor')}</TableHead>
            <TableHead>{t('opd.visits.status')}</TableHead>
            <TableHead className="text-right">{t('opd.visits.fee')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visits.data.items.map((v) => (
            <TableRow key={v.id}>
              <TableCell>{showDate(v.visitDate)}</TableCell>
              <TableCell className="font-mono">{v.token}</TableCell>
              <TableCell>
                {v.doctor.name}
                <span className="block text-xs text-muted-foreground">{v.doctor.department.name}</span>
              </TableCell>
              <TableCell>
                <StatusBadge tone={visitTone[v.status] ?? 'neutral'}>
                  {t(`opd.visitStatus.${v.status}`)}
                </StatusBadge>
              </TableCell>
              <TableCell className="text-right">
                <Money paise={v.fee.paise} />
                <span className="block text-xs text-muted-foreground">{t(`opd.feeKind.${v.fee.kind}`)}</span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
