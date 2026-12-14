import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useAdjustStock,
  useCreateStockPurchaseReturn,
  useListStockSuppliers,
  useWriteOffExpiredStock,
} from '@/api/generated/stock/stock';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { invalidateStock } from './cache';
import { expiryText } from './utils';

/** The batch a dialog acts on. */
export type BatchRef = { batchId: string; batchNo: string; expiry: string; qty: number; itemName: string };
export type BatchAction = 'adjust' | 'return' | 'writeOff';

/** Opens the dialog for one action on one batch (stock.adjust). */
export function BatchActionDialog({
  batch,
  action,
  onClose,
}: {
  batch: BatchRef | null;
  action: BatchAction | null;
  onClose: () => void;
}) {
  if (!batch || !action) return null;
  if (action === 'writeOff') return <WriteOffDialog batch={batch} onClose={onClose} />;
  return <MoveDialog batch={batch} action={action} onClose={onClose} />;
}

const title = (b: BatchRef) => `${b.itemName} · ${b.batchNo} · ${expiryText(b.expiry)}`;

/** Correct a batch (found + / lost or damaged -) or send units back to a supplier. */
function MoveDialog({
  batch,
  action,
  onClose,
}: {
  batch: BatchRef;
  action: 'adjust' | 'return';
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const adjust = useAdjustStock();
  const giveBack = useCreateStockPurchaseReturn();
  const suppliers = useListStockSuppliers(
    { active: 'true', page: 1, pageSize: 100 },
    { query: { enabled: action === 'return', staleTime: 60_000 } },
  );
  const schema = z
    .object({
      qty: z.string().trim(),
      supplierId: z.string(),
      reason: z.string().trim().min(3, 'stock.batch.errors.reason').max(500, 'masters.errors.tooLong'),
    })
    .superRefine((v, ctx) => {
      const ok =
        action === 'adjust'
          ? /^-?\d{1,6}$/.test(v.qty) && Number(v.qty) !== 0 && batch.qty + Number(v.qty) >= 0
          : /^\d{1,6}$/.test(v.qty) && Number(v.qty) >= 1 && Number(v.qty) <= batch.qty;
      if (!ok) ctx.addIssue({ code: 'custom', path: ['qty'], message: `stock.batch.errors.${action}Qty` });
      if (action === 'return' && !v.supplierId) {
        ctx.addIssue({ code: 'custom', path: ['supplierId'], message: 'stock.grn.errors.supplier' });
      }
    });
  type V = z.infer<typeof schema>;
  const form = useForm<V>({
    resolver: zodResolver(schema),
    defaultValues: { qty: '', supplierId: '', reason: '' },
  });
  const [formError, setFormError] = useState<string | null>(null);
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      if (action === 'adjust') {
        await adjust.mutateAsync({ data: { batchId: batch.batchId, qty: Number(v.qty), reason: v.reason } });
        toast.success(t('stock.batch.adjusted'));
      } else {
        const res = await giveBack.mutateAsync({
          data: {
            supplierId: v.supplierId,
            reason: v.reason,
            lines: [{ batchId: batch.batchId, qty: Number(v.qty) }],
          },
        });
        toast.success(t('stock.batch.returned', { no: res.returnNo }));
      }
      await invalidateStock(queryClient);
      onClose();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { INSUFFICIENT_STOCK: ['qty', 'stock.batch.errors.notEnough'] },
          fields: { qty: true, reason: true, supplierId: true },
        }),
      );
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(`stock.batch.${action}Title`)}</DialogTitle>
            <DialogDescription>
              {title(batch)} · {t('stock.batch.inStock', { qty: batch.qty })}
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {formError}
            </p>
          )}
          {action === 'return' && (
            <FormField id="batch-supplier" label={t('stock.grn.supplier')} error={errors.supplierId}>
              <NativeSelect
                id="batch-supplier"
                emptyLabel={t('stock.grn.chooseSupplier')}
                options={(suppliers.data?.items ?? []).map((s) => [s.id, s.name])}
                aria-invalid={!!errors.supplierId}
                {...form.register('supplierId')}
              />
            </FormField>
          )}
          <FormField
            id="batch-qty"
            label={t(`stock.batch.${action}Qty`)}
            error={errors.qty}
            hint={action === 'adjust' ? t('stock.batch.adjustHint') : undefined}
          >
            <Input
              id="batch-qty"
              autoFocus
              inputMode="numeric"
              className="h-11"
              aria-invalid={!!errors.qty}
              {...form.register('qty')}
            />
          </FormField>
          <FormField id="batch-reason" label={t('reason.label')} error={errors.reason}>
            <Textarea id="batch-reason" aria-invalid={!!errors.reason} {...form.register('reason')} />
          </FormField>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={isSubmitting}
              onClick={onClose}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={isSubmitting}>
              {isSubmitting ? t('common.saving') : t(`stock.batch.${action}Confirm`)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Write off what is left of an expired batch (it leaves stock through the ledger as EXPIRE). */
function WriteOffDialog({ batch, onClose }: { batch: BatchRef; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const writeOff = useWriteOffExpiredStock();
  return (
    <ReasonDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('stock.batch.writeOffTitle')}
      description={`${title(batch)} · ${t('stock.batch.inStock', { qty: batch.qty })}`}
      confirmLabel={t('stock.batch.writeOffConfirm')}
      minLength={3}
      pending={writeOff.isPending}
      onConfirm={(reason) => {
        writeOff
          .mutateAsync({ data: { batchId: batch.batchId, reason } })
          .then(async () => {
            toast.success(t('stock.batch.writtenOff'));
            await invalidateStock(queryClient);
            onClose();
          })
          .catch((error: unknown) => {
            toast.error(applyApiError({ setError: () => undefined }, error) ?? t('errors.generic'));
          });
      }}
    />
  );
}
