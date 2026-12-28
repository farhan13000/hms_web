import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { hrErrorText, invalidateHr } from './utils';

/** Run an HR write, toast the result, reload the HR screens. Undefined when it failed. */
export function useHrAction() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await fn();
      if (done) toast.success(done);
      await invalidateHr(queryClient);
      return result;
    } catch (err) {
      toast.error(hrErrorText(t, err));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
