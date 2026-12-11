import { Copy, MonitorPlay, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { OpdDisplayDevice, OpdDisplayDeviceCreated } from '@/api/generated/model';
import {
  useCreateOpdDisplayDevice,
  useDeactivateOpdDisplayDevice,
  useListOpdDisplayDevices,
} from '@/api/generated/opd/opd';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { setupLink } from './displayConfig';
import { useOpdDoctors } from './useOpdDoctors';
import { opdError, showDate, time12, todayIST } from './utils';

const MAX_DOCTORS = 12;

/** "2026-12-11T09:30:00Z" → "11-12-2026 03:00 PM" in IST. */
function dateTimeIST(iso: string): string {
  const d = new Date(iso);
  const hhmm = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  }).format(d);
  return `${showDate(todayIST(d))} ${time12(hhmm)}`;
}

/** New TV: a name and the doctors it shows. On save the set-up link (with the one-time token) is shown once. */
function AddDisplayDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const { doctors } = useOpdDoctors('');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<OpdDisplayDeviceCreated | null>(null);
  const create = useCreateOpdDisplayDevice();
  const link = created ? setupLink(window.location.origin, created.token, picked) : '';
  const nameShort = name.trim().length < 2;

  return (
    <Dialog open onOpenChange={(o) => !o && !create.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{created ? t('opd.displays.createdTitle') : t('opd.displays.add')}</DialogTitle>
          <DialogDescription>
            {created ? t('opd.displays.createdText') : t('opd.displays.addText')}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="space-y-2">
            <Field>
              <FieldLabel htmlFor={`${id}-link`}>{t('opd.displays.link')}</FieldLabel>
              <Input
                id={`${id}-link`}
                readOnly
                value={link}
                className="h-11 font-mono text-xs"
                onFocus={(e) => e.target.select()}
              />
            </Field>
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() =>
                void navigator.clipboard
                  .writeText(link)
                  .then(() => toast.success(t('opd.displays.copied')))
                  .catch(() => toast.error(t('opd.displays.copyFailed')))
              }
            >
              <Copy aria-hidden />
              {t('opd.displays.copy')}
            </Button>
          </div>
        ) : (
          <form
            id={`${id}-form`}
            className="space-y-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (nameShort || !picked.length || create.isPending) return;
              setError(null);
              create.mutate(
                { data: { name: name.trim() } },
                { onSuccess: setCreated, onError: (err) => setError(opdError(t, err)) },
              );
            }}
          >
            <Field data-invalid={nameShort && name !== ''}>
              <FieldLabel htmlFor={`${id}-name`}>{t('opd.displays.name')}</FieldLabel>
              <Input
                id={`${id}-name`}
                autoFocus
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-11"
                placeholder={t('opd.displays.namePlaceholder')}
              />
            </Field>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                {t('opd.displays.doctors', { max: MAX_DOCTORS })}
              </legend>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
                {doctors.map((d) => {
                  const checked = picked.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded px-2 hover:bg-muted"
                    >
                      <Checkbox
                        checked={checked}
                        disabled={!checked && picked.length >= MAX_DOCTORS}
                        onCheckedChange={(on) =>
                          setPicked((p) => (on ? [...p, d.id] : p.filter((x) => x !== d.id)))
                        }
                      />
                      <span>
                        {d.name}
                        <span className="ml-2 text-xs text-muted-foreground">{d.department.name}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {error && <FieldError>{error}</FieldError>}
          </form>
        )}
        <DialogFooter>
          {created ? (
            <Button className="min-h-11" onClick={onClose}>
              {t('common.done')}
            </Button>
          ) : (
            <>
              <Button variant="outline" className="min-h-11" disabled={create.isPending} onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                form={`${id}-form`}
                className="min-h-11"
                disabled={nameShort || !picked.length || create.isPending}
              >
                {create.isPending ? t('common.saving') : t('opd.displays.create')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** /opd/displays (admin): the waiting-area TVs. Each has its own token; turning one off stops it at once. */
export function DisplayDevicesPage() {
  const { t } = useTranslation();
  const devices = useListOpdDisplayDevices();
  const deactivate = useDeactivateOpdDisplayDevice();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<OpdDisplayDevice | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('opd.displays.title')}
        description={t('opd.displays.description')}
        actions={
          <Button className="min-h-11" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            {t('opd.displays.add')}
          </Button>
        }
      />
      {devices.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : devices.isError ? (
        <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />
      ) : devices.data?.items.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('opd.displays.name')}</TableHead>
              <TableHead>{t('opd.displays.status')}</TableHead>
              <TableHead>{t('opd.displays.lastSeen')}</TableHead>
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {devices.data.items.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="font-medium">{d.name}</TableCell>
                <TableCell>
                  <StatusBadge tone={d.isActive ? 'success' : 'neutral'}>
                    {d.isActive ? t('opd.displays.active') : t('opd.displays.inactive')}
                  </StatusBadge>
                </TableCell>
                <TableCell>{d.lastSeenAt ? dateTimeIST(d.lastSeenAt) : t('opd.displays.never')}</TableCell>
                <TableCell className="text-right">
                  {d.isActive && (
                    <Button size="sm" variant="outline" className="min-h-10" onClick={() => setRemoving(d)}>
                      {t('opd.displays.deactivate')}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState
          icon={MonitorPlay}
          title={t('opd.displays.empty')}
          description={t('opd.displays.emptyText')}
        />
      )}
      {adding && (
        <AddDisplayDialog
          onClose={() => {
            setAdding(false);
            void devices.refetch();
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('opd.displays.deactivateTitle', { name: removing?.name ?? '' })}
        description={t('opd.displays.deactivateText')}
        confirmLabel={t('opd.displays.deactivate')}
        destructive
        pending={deactivate.isPending}
        onConfirm={() =>
          removing &&
          deactivate.mutate(
            { id: removing.id },
            {
              onSuccess: () => {
                toast.success(t('opd.displays.deactivated'));
                setRemoving(null);
                void devices.refetch();
              },
              onError: (err) => toast.error(opdError(t, err)),
            },
          )
        }
      />
    </div>
  );
}
