import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { OtCase, OtCaseResult } from '@/api/generated/model';
import { invalidateOt, otErrorText } from './utils';

/** Run an OT write, show its warnings, reload the OT screens. Returns true when it worked. */
export function useOtAction() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<OtCase | OtCaseResult>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      const result = await fn();
      if (done) toast.success(done);
      if ('warnings' in result) for (const w of result.warnings) toast.warning(w);
      await invalidateOt(queryClient);
      return true;
    } catch (err) {
      toast.error(otErrorText(t, err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
