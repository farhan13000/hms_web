import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { assetErrorText, invalidateAssets } from './utils';

/** Run an assets write, toast the result, reload the assets screens. Undefined when it failed. */
export function useAssetAction() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await fn();
      if (done) toast.success(done);
      await invalidateAssets(queryClient);
      return result;
    } catch (err) {
      toast.error(assetErrorText(t, err));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
