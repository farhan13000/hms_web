import { CheckCircle2, Circle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListDepartments } from '@/api/generated/masters-departments/masters-departments';
import { useListDoctors } from '@/api/generated/masters-doctors/masters-doctors';
import { useGetHospitalProfile } from '@/api/generated/masters-hospital/masters-hospital';
import { useListServices } from '@/api/generated/masters-services/masters-services';
import { problemOf } from '@/api/problem';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const ONE = { page: 1, pageSize: 1 };

/**
 * "Set up your hospital" on the dashboard for admins (admin.settings.manage + admin.masters.view), until the
 * profile is saved and there is at least one department, doctor and service. Disappears when all are done.
 */
export function SetupChecklist() {
  const { t } = useTranslation();
  const profile = useGetHospitalProfile({
    query: { retry: (count, error) => problemOf(error)?.status !== 404 && count < 1 },
  });
  const departments = useListDepartments(ONE);
  const doctors = useListDoctors(ONE);
  const services = useListServices(ONE);

  const loading = profile.isPending || departments.isPending || doctors.isPending || services.isPending;
  if (loading) return null;
  // Another error than "not set up yet": leave it to the pages themselves.
  if ((profile.isError && problemOf(profile.error)?.status !== 404) || departments.isError) return null;

  const steps = [
    { key: 'hospital', path: '/admin/hospital', done: !!profile.data },
    { key: 'departments', path: '/admin/departments', done: (departments.data?.total ?? 0) > 0 },
    { key: 'doctors', path: '/admin/doctors', done: (doctors.data?.total ?? 0) > 0 },
    { key: 'services', path: '/admin/services', done: (services.data?.total ?? 0) > 0 },
  ];
  if (steps.every((s) => s.done)) return null;

  return (
    <Card className="mb-4 border-l-4 border-admin">
      <CardHeader>
        <CardTitle>{t('setup.title')}</CardTitle>
        <CardDescription>{t('setup.text')}</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-2 sm:grid-cols-2">
          {steps.map((s, i) => (
            <li key={s.key}>
              <Link
                to={s.path}
                className="flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              >
                {s.done ? (
                  <CheckCircle2 className="size-5 shrink-0 text-admin" aria-hidden />
                ) : (
                  <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span>
                  {i + 1}. {t(`setup.steps.${s.key}`)}
                  <span className="sr-only"> — {s.done ? t('setup.done') : t('setup.todo')}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
