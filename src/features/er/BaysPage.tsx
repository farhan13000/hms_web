import { useQueryClient } from '@tanstack/react-query';
import { BedSingle, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { createErBay, updateErBay, useListErBays } from '@/api/generated/er/er';
import type { ErBay, ErBayZone } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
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
import { Switch } from '@/components/ui/switch';
import { NativeSelect } from '@/features/patients/fields';
import { ErTabs } from './ErTabs';
import { erErrorText, invalidateEr, num, ZONES } from './utils';

/** /er/bays: the ER beds by zone (resus, acute, fast track, observation); the board and triage pick from these. */
export function BaysPage() {
  const { t } = useTranslation();
  const bays = useListErBays({ includeInactive: 'true' });
  const [editing, setEditing] = useState<ErBay | 'new' | null>(null);
  return (
    <>
      <PageHeader
        title={t('er.bays.title')}
        description={t('er.bays.description')}
        actions={
          <Button className="min-h-11" onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            {t('er.bays.add')}
          </Button>
        }
      />
      <ErTabs />
      {bays.isError ? (
        <ErrorState error={bays.error} onRetry={() => void bays.refetch()} />
      ) : !bays.data ? (
        <Skeleton className="h-40 w-full" />
      ) : bays.data.length === 0 ? (
        <EmptyState icon={BedSingle} title={t('er.bays.emptyTitle')} description={t('er.bays.emptyText')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm" aria-label={t('er.bays.title')}>
            <thead className="bg-muted/60 text-left">
              <tr>
                {(['code', 'name', 'zone', 'order', 'status', 'patient', 'actions'] as const).map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">
                    {t(`er.bays.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bays.data.map((b) => (
                <tr key={b.id} className="border-t">
                  <td className="px-3 py-2 font-mono font-semibold">{b.code}</td>
                  <td className="px-3 py-2">{b.name}</td>
                  <td className="px-3 py-2">{t(`er.zone.${b.zone}`)}</td>
                  <td className="px-3 py-2 tabular-nums">{b.sortOrder}</td>
                  <td className="px-3 py-2">
                    <StatusBadge tone={b.isActive ? 'success' : 'neutral'}>
                      {b.isActive ? t('er.bays.active') : t('er.bays.inactive')}
                    </StatusBadge>
                  </td>
                  <td className="px-3 py-2 font-mono">{b.occupiedBy?.visitNo ?? '—'}</td>
                  <td className="px-3 py-2">
                    <Button variant="outline" size="sm" className="min-h-9" onClick={() => setEditing(b)}>
                      {t('common.edit')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <BayDialog bay={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function BayDialog({ bay, onClose }: { bay: ErBay | null; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [v, setV] = useState({
    code: bay?.code ?? '',
    name: bay?.name ?? '',
    zone: (bay?.zone ?? 'ACUTE') as ErBayZone,
    sortOrder: String(bay?.sortOrder ?? 0),
    isActive: bay?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: 'code' | 'name' | 'zone' | 'sortOrder') => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need: Record<string, string> = {};
    if (!bay && !/^[A-Za-z0-9-]{1,12}$/.test(v.code.trim())) need.code = t('er.bays.errors.code');
    if (v.name.trim().length < 1) need.name = t('er.bays.errors.name');
    setErrors(need);
    if (Object.keys(need).length) return;
    const sortOrder = Math.round(num(v.sortOrder) ?? 0);
    setBusy(true);
    try {
      if (bay) {
        await updateErBay(bay.id, { name: v.name.trim(), zone: v.zone, sortOrder, isActive: v.isActive });
      } else {
        await createErBay({
          code: v.code.trim().toUpperCase(),
          name: v.name.trim(),
          zone: v.zone,
          sortOrder,
        });
      }
      toast.success(t('er.bays.saved'));
      void invalidateEr(queryClient);
      onClose();
    } catch (err) {
      if (problemOf(err)?.code === 'BAY_CODE_EXISTS') setErrors({ code: erErrorText(t, err) });
      else toast.error(erErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{bay ? t('er.bays.edit', { code: bay.code }) : t('er.bays.add')}</DialogTitle>
            <DialogDescription>{t('er.bays.dialogText')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {!bay && (
              <Field data-invalid={!!errors.code}>
                <FieldLabel htmlFor={`${id}-code`}>{t('er.bays.cols.code')}</FieldLabel>
                <Input id={`${id}-code`} className="h-11" value={v.code} onChange={set('code')} autoFocus />
                {errors.code && <FieldError>{errors.code}</FieldError>}
              </Field>
            )}
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor={`${id}-name`}>{t('er.bays.cols.name')}</FieldLabel>
              <Input id={`${id}-name`} className="h-11" value={v.name} onChange={set('name')} />
              {errors.name && <FieldError>{errors.name}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-zone`}>{t('er.bays.cols.zone')}</FieldLabel>
              <NativeSelect
                id={`${id}-zone`}
                value={v.zone}
                options={ZONES.map((z) => [z, t(`er.zone.${z}`)])}
                onChange={set('zone')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-order`}>{t('er.bays.cols.order')}</FieldLabel>
              <Input
                id={`${id}-order`}
                inputMode="numeric"
                className="h-11"
                value={v.sortOrder}
                onChange={set('sortOrder')}
              />
            </Field>
            {bay && (
              <label className="flex min-h-11 items-center gap-2">
                <Switch checked={v.isActive} onCheckedChange={(c) => setV((x) => ({ ...x, isActive: c }))} />
                {t('er.bays.active')}
              </label>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
