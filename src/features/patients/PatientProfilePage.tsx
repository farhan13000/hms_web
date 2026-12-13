import { useQueryClient } from '@tanstack/react-query';
import { GitMerge, ReceiptIndianRupee, UserX } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { getGetPatientQueryKey, useGetPatient } from '@/api/generated/patients/patients';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PatientBanner } from '@/components/hms/PatientBanner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PatientBills } from '@/features/billing/PatientBills';
import { PatientVisits } from '@/features/opd/PatientVisits';
import { patientPath } from './display';
import { PatientAlerts } from './PatientAlerts';
import { PatientDetails } from './PatientDetails';
import { PrintPatientButton } from './PrintPatient';

/** /patients/:id, the patient's profile (spec W5): identity banner, then Details / Visits / Bills. */
export function PatientProfilePage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const patient = useGetPatient(id, { query: { retry: false } });
  const problem = problemOf(patient.error);

  // A merged record redirects to the one that was kept (spec TC-10).
  const survivor = problem?.code === 'PATIENT_MERGED' ? problem.survivor : undefined;
  useEffect(() => {
    if (!survivor) return;
    toast.info(t('patients.profile.redirected', { uhid: survivor.uhid }));
    void navigate(patientPath(survivor.id), { replace: true, state: { from: location.pathname } });
  }, [survivor, navigate, t, location.pathname]);

  if (patient.isLoading || survivor) {
    return (
      <div className="space-y-4" aria-busy>
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (problem?.code === 'PATIENT_NOT_FOUND' || problem?.code === 'VALIDATION_FAILED') {
    return (
      <EmptyState
        icon={UserX}
        title={t('patients.profile.notFound')}
        action={
          <Button asChild variant="outline" className="min-h-11">
            <Link to="/registration">{t('patients.profile.backToSearch')}</Link>
          </Button>
        }
      />
    );
  }
  if (patient.error || !patient.data) {
    return <ErrorState error={patient.error} onRetry={() => void patient.refetch()} />;
  }

  const p = patient.data;
  const refresh = () => queryClient.invalidateQueries({ queryKey: getGetPatientQueryKey(id) });

  return (
    <div className="space-y-4">
      <PatientBanner
        patient={p}
        actions={
          <>
            <PrintPatientButton patient={p} layout="card" />
            <PrintPatientButton patient={p} layout="wristband" />
            <PrintPatientButton patient={p} layout="a5" />
            <Can permission="patient.merge">
              <Button asChild variant="outline" className="min-h-11">
                <Link to={`/patients/merge?a=${p.id}`}>
                  <GitMerge aria-hidden />
                  {t('patients.profile.merge')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <Tabs defaultValue="details">
        <TabsList>
          <TabsTrigger value="details" className="min-h-10">
            {t('patients.profile.tabs.details')}
          </TabsTrigger>
          <TabsTrigger value="visits" className="min-h-10">
            {t('patients.profile.tabs.visits')}
          </TabsTrigger>
          <TabsTrigger value="bills" className="min-h-10">
            {t('patients.profile.tabs.bills')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="details" className="grid gap-4 pt-2 xl:grid-cols-[1fr_22rem]">
          <PatientDetails
            key={p.version}
            patient={p}
            onSaved={(next) => queryClient.setQueryData(getGetPatientQueryKey(id), next)}
            onReload={() => void refresh()}
          />
          <PatientAlerts patient={p} onChanged={() => void refresh()} />
        </TabsContent>
        <TabsContent value="visits">
          {/* The visit list needs opd.view; without it the tab says so instead of showing an error. */}
          <Can permission="opd.view" fallback={<EmptyState title={t('patients.profile.visitsHidden')} />}>
            <PatientVisits patientId={p.id} />
          </Can>
        </TabsContent>
        <TabsContent value="bills">
          <Can
            permission="billing.view"
            fallback={<EmptyState icon={ReceiptIndianRupee} title={t('patients.profile.billsHidden')} />}
          >
            <PatientBills patientId={p.id} />
          </Can>
        </TabsContent>
      </Tabs>
    </div>
  );
}
