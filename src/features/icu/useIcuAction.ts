import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { icuErrorText, invalidateIcu } from './utils';

/** Run an ICU write, toast the result, reload the ICU screens. Returns the result, or undefined when it failed. */
export function useIcuAction() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(
    fn: () => Promise<T>,
    done?: string,
    onError?: (err: unknown) => boolean,
  ): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await fn();
      if (done) toast.success(done);
      await invalidateIcu(queryClient);
      return result;
    } catch (err) {
      // a caller may show the error itself (e.g. on the right row); else a toast
      if (!onError?.(err)) toast.error(icuErrorText(t, err));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
