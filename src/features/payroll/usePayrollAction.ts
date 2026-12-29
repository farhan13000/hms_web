import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { invalidatePayroll, payrollErrorText } from './utils';

/** Run a payroll write, toast the result, reload the payroll screens. Undefined when it failed. */
export function usePayrollAction() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await fn();
      if (done) toast.success(done);
      await invalidatePayroll(queryClient);
      return result;
    } catch (err) {
      toast.error(payrollErrorText(t, err));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
