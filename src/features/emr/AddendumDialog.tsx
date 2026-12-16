import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAddEmrNoteAddendum } from '@/api/generated/emr/emr';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { emrError } from './consult';

const schema = z.object({
  text: z.string().trim().min(1, 'emr.errors.addendumText').max(5000),
  reason: z.string().trim().min(3, 'emr.errors.addendumReason').max(500),
});

type AddendumProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
};

/** A signed OPD note is locked; a correction is added below it as an addendum, with the reason. */
export function AddendumDialog({ visitId, ...props }: AddendumProps & { visitId: string }) {
  const add = useAddEmrNoteAddendum();
  return (
    <AddendumFormDialog
      {...props}
      save={(data) => add.mutateAsync({ visitId, data })}
      pending={add.isPending}
    />
  );
}

/** The addendum box for any signed document: `save` sends it (OPD note, IP note, discharge summary). */
export function AddendumFormDialog({
  open,
  onOpenChange,
  onAdded,
  save,
  pending,
}: AddendumProps & { save: (data: { text: string; reason: string }) => Promise<unknown>; pending: boolean }) {
  const { t } = useTranslation();
  const textId = useId();
  const reasonId = useId();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { text: '', reason: '' } });
  useEffect(() => {
    if (open) form.reset({ text: '', reason: '' });
  }, [open, form]);
  const submit = form.handleSubmit((data) =>
    save(data).then(
      () => {
        toast.success(t('emr.addendum.added'));
        onOpenChange(false);
        onAdded();
      },
      (err: unknown) => {
        const top = applyApiError(form, err, { fields: { text: true, reason: true } });
        if (top) toast.error(emrError(t, err));
      },
    ),
  );
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.stopPropagation();
            void submit(e);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('emr.addendum.title')}</DialogTitle>
            <DialogDescription>{t('emr.addendum.description')}</DialogDescription>
          </DialogHeader>
          <FormField id={textId} label={t('emr.addendum.text')} error={form.formState.errors.text}>
            <Textarea id={textId} autoFocus rows={4} {...form.register('text')} />
          </FormField>
          <FormField id={reasonId} label={t('emr.addendum.reason')} error={form.formState.errors.reason}>
            <Textarea id={reasonId} rows={2} {...form.register('reason')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? t('common.saving') : t('emr.addendum.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
