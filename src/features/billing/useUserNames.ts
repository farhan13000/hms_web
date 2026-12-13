import { useGetUserNames } from '@/api/generated/users/users';

/**
 * Staff names for user ids on a screen ("received by", "approved by"). One request for all of them, sorted so the
 * cache key does not depend on the order; unknown ids show as a short id.
 */
export function useUserNames(ids: readonly (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))].sort().slice(0, 100);
  const query = useGetUserNames(
    { ids: unique.join(',') },
    { query: { enabled: unique.length > 0, staleTime: 5 * 60_000 } },
  );
  const names = new Map((query.data?.items ?? []).map((u) => [u.id, u.name]));
  return (id: string | null | undefined): string => (id ? (names.get(id) ?? `#${id.slice(-6)}`) : '–');
}
