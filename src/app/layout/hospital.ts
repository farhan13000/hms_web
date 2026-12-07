import { useGetPublicHospital } from '@/api/generated/masters-hospital/masters-hospital';

/**
 * The hospital's name from its profile (GET /hospital/public, no sign-in needed), for the login page and the
 * top bar. undefined until the profile is saved or while it loads; callers show the app name instead.
 */
export function useHospitalName(): string | undefined {
  const { data } = useGetPublicHospital({ query: { staleTime: 5 * 60_000, retry: false } });
  return data?.name ?? undefined;
}
