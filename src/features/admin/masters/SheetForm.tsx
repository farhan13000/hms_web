import type { FormEvent, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

/** The side panel every master form opens in. Children render only while open, so each opening starts fresh. */
export function FormSheet({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">{open && children}</SheetContent>
    </Sheet>
  );
}

/** Header, top error, fields and Cancel / Save of a form inside FormSheet. */
export function SheetForm({
  title,
  description,
  formError,
  submitting,
  submitLabel,
  onSubmit,
  onCancel,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  formError: string | null;
  submitting: boolean;
  submitLabel?: ReactNode;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <form onSubmit={onSubmit} noValidate className="flex min-h-full flex-col">
      <SheetHeader>
        <SheetTitle>{title}</SheetTitle>
        {description && <SheetDescription>{description}</SheetDescription>}
      </SheetHeader>
      <div className="flex-1 space-y-4 px-4">
        {formError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        {children}
      </div>
      <SheetFooter className="flex-row justify-end">
        <Button type="button" variant="outline" className="min-h-11" onClick={onCancel} disabled={submitting}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="min-h-11" disabled={submitting}>
          {submitting ? t('common.saving') : (submitLabel ?? t('common.save'))}
        </Button>
      </SheetFooter>
    </form>
  );
}
