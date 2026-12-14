import { useEffect, useState } from 'react';
import { useQuotePharmacySale } from '@/api/generated/pharmacy/pharmacy';
import type { PharmacySaleQuote, QuotePharmacySaleRequest } from '@/api/generated/model';

type Result = { key: string; data?: PharmacySaleQuote; error?: unknown };

/**
 * Asks the API what the cart costs (POST /pharmacy/sales/quote: FEFO batches, MRP, GST worked out of the MRP, the
 * rounded total) whenever the cart changes, a moment after the last keystroke. Totals always come from the API.
 * An answer for an older cart is dropped.
 */
export function useCartQuote(request: QuotePharmacySaleRequest | null, waitMs = 200) {
  const { mutateAsync } = useQuotePharmacySale();
  const key = request ? JSON.stringify(request) : '';
  const [result, setResult] = useState<Result>({ key: '' });
  useEffect(() => {
    if (!key) return;
    let live = true;
    const timer = setTimeout(() => {
      mutateAsync({ data: JSON.parse(key) as QuotePharmacySaleRequest }).then(
        (data) => live && setResult({ key, data }),
        (error: unknown) => live && setResult({ key, error }),
      );
    }, waitMs);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, mutateAsync, waitMs]);
  const current = result.key === key && key ? result : null;
  return { quote: current?.data, error: current?.error, pending: !!key && !current };
}
