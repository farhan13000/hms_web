import type { QueryClient } from '@tanstack/react-query';

/**
 * After a stock change (master, GRN, adjustment, sale, return) every stock and pharmacy list is reloaded: balances,
 * near-expiry, the ledger and the counter's lookups all read the same stock.
 */
export const invalidateStock = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/stock/') || q.queryKey[0].startsWith('/pharmacy/')),
  });
