import { useListDepartmentOptions } from '@/api/generated/masters-departments/masters-departments';
import { useListDoctorOptions } from '@/api/generated/masters-doctors/masters-doctors';

/** Active clinical departments and doctors for the OPD screens (pickers from the masters, max 50 each). */
export function useOpdDoctors(departmentId: string) {
  const departments = useListDepartmentOptions(
    { type: 'CLINICAL', limit: 50 },
    { query: { staleTime: 60_000 } },
  );
  const doctors = useListDoctorOptions(
    { limit: 50, ...(departmentId ? { departmentId } : {}) },
    { query: { staleTime: 60_000 } },
  );
  return { departments: departments.data ?? [], doctors: doctors.data ?? [], loading: doctors.isLoading };
}
