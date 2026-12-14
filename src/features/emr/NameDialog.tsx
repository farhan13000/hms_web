import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FormField } from '@/features/admin/masters/fields';

const schema = z.object({ name: z.string().trim().min(1, 'emr.errors.name').max(100) });

/** Asks for a name: a note template or a favourite prescription set. */
export function NameDialog({
  open,
  onOpenChange,
  title,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  pending: boolean;
  onConfirm: (name: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: '' } });
  useEffect(() => {
    if (open) form.reset({ name: '' });
  }, [open, form]);
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.stopPropagation(); // the dialog sits inside the consult form in the React tree
            void form.handleSubmit((v) => onConfirm(v.name.trim()))(e);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <FormField id={id} label={t('emr.templateName')} error={form.formState.errors.name}>
            <Input id={id} autoFocus maxLength={100} {...form.register('name')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
