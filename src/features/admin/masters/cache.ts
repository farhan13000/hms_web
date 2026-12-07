import type { QueryClient } from '@tanstack/react-query';

/**
 * After any master is saved, every master list and picker is reloaded: doctors show department names, services
 * show categories, and pickers hide what was just deactivated.
 */
export const invalidateMasters = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/masters/'),
  });
