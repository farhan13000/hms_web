import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** Shows a temporary password once (the API never shows it again). */
export function TemporaryPasswordDialog({
  value,
  onClose,
}: {
  value: { username: string; password: string } | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value.password);
      toast.success(t('common.copied'));
    } catch {
      toast.error(t('users.copyFailed'));
    }
  };

  return (
    <Dialog open={!!value} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('users.tempPassword.title')}</DialogTitle>
          <DialogDescription>
            {t('users.tempPassword.text', { username: value?.username ?? '' })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/50 p-4">
          <code className="text-2xl font-semibold tracking-wider" data-testid="temporary-password">
            {value?.password}
          </code>
          <Button variant="outline" className="min-h-11" onClick={() => void copy()}>
            <Copy aria-hidden />
            {t('common.copy')}
          </Button>
        </div>
        <DialogFooter>
          <Button className="min-h-11" onClick={onClose}>
            {t('common.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
