import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Plus, Warehouse } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useListIpdWards } from '@/api/generated/ipd/ipd';
import type { PharmacyStore } from '@/api/generated/model';
import {
  useCreatePharmacyStore,
  useCreatePharmacyTransfer,
  useListPharmacyStores,
  useUpdatePharmacyStore,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { useListStockItems } from '@/api/generated/stock/stock';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { FormDialog, QtyInput } from './components';
import { invalidatePharmacyIp, ipErrorText, newKey, problemCode } from './utils';

const TYPES = ['IP', 'WARD', 'OT', 'ICU', 'ER'] as const;

/**
 * /pharmacy/stores: the main store and the sub-stores (IP pharmacy, ward floor stock, OT, ICU, ER). Admins with
 * pharmacy.store.manage add and change them; stock moves between stores by transfer (out at dispatch, in at receipt).
 */
export function StoresPage() {
  const { t } = useTranslation();
  const has = usePermissions();
  const stores = useListPharmacyStores({});
  const [creating, setCreating] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const queryClient = useQueryClient();
  const update = useUpdatePharmacyStore();
  const items = stores.data?.items ?? [];
  const change = (s: PharmacyStore, data: { isActive?: boolean; hasControlled?: boolean }) =>
    update.mutate(
      { id: s.id, data },
      {
        onSuccess: () => {
          toast.success(t('ipPharmacy.stores.saved'));
          void invalidatePharmacyIp(queryClient);
        },
        onError: (err) => toast.error(ipErrorText(t, err)),
      },
    );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('ipPharmacy.stores.title')}
        description={t('ipPharmacy.stores.description')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Can permission="stock.transfer">
              <Button variant="outline" className="min-h-11" onClick={() => setTransferring(true)}>
                <ArrowRightLeft aria-hidden />
                {t('ipPharmacy.transfer.button')}
              </Button>
            </Can>
            <Can permission="pharmacy.store.manage">
              <Button className="min-h-11" onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                {t('ipPharmacy.stores.add')}
              </Button>
            </Can>
          </div>
        }
      />
      {stores.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : stores.isError ? (
        <ErrorState error={stores.error} onRetry={() => void stores.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Warehouse} title={t('ipPharmacy.stores.none')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                {(['code', 'name', 'type', 'ward', 'controlled', 'active'] as const).map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">
                    {t(`ipPharmacy.stores.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2 font-mono">{s.code}</td>
                  <td className="px-3 py-2">
                    {s.name}
                    {s.isMain && (
                      <span className="ml-2">
                        <StatusBadge tone="info">{t('ipPharmacy.stores.main')}</StatusBadge>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">{t(`ipPharmacy.storeType.${s.type}`)}</td>
                  <td className="px-3 py-2">{s.ward?.name ?? '—'}</td>
                  <td className="px-3 py-2">
                    <Switch
                      aria-label={t('ipPharmacy.stores.controlledFor', { store: s.name })}
                      checked={s.hasControlled}
                      disabled={!has('pharmacy.store.manage') || update.isPending}
                      onCheckedChange={(v) => change(s, { hasControlled: v })}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <Switch
                      aria-label={t('ipPharmacy.stores.activeFor', { store: s.name })}
                      checked={s.isActive}
                      disabled={s.isMain || !has('pharmacy.store.manage') || update.isPending}
                      onCheckedChange={(v) => change(s, { isActive: v })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <StoreDialog onClose={() => setCreating(false)} />}
      {transferring && <TransferDialog stores={items} onClose={() => setTransferring(false)} />}
    </div>
  );
}

const storeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/, 'ipPharmacy.stores.e.code'),
    name: z.string().trim().min(2, 'ipPharmacy.stores.e.name').max(100),
    type: z.enum(TYPES),
    wardId: z.string(),
    hasControlled: z.boolean(),
  })
  .refine((v) => v.type !== 'WARD' || !!v.wardId, { path: ['wardId'], message: 'ipPharmacy.stores.e.ward' });
type StoreValues = z.infer<typeof storeSchema>;

function StoreDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreatePharmacyStore();
  const wards = useListIpdWards({ includeInactive: 'false' }, { query: { retry: false } });
  const form = useForm<StoreValues>({
    resolver: zodResolver(storeSchema),
    defaultValues: { code: '', name: '', type: 'WARD', wardId: '', hasControlled: false },
  });
  const err = form.formState.errors;
  const type = useWatch({ control: form.control, name: 'type' });
  const submit = form.handleSubmit((v) =>
    create.mutate(
      {
        data: {
          code: v.code.toUpperCase(),
          name: v.name,
          type: v.type,
          hasControlled: v.hasControlled,
          ...(v.type === 'WARD' ? { wardId: v.wardId } : {}),
        },
      },
      {
        onSuccess: (s) => {
          toast.success(t('ipPharmacy.stores.created', { name: s.name }));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (e) => {
          const code = problemCode(e);
          if (code === 'CODE_EXISTS') form.setError('code', { message: 'ipPharmacy.errors.CODE_EXISTS' });
          else if (code === 'WARD_STORE_EXISTS' || code === 'WARD_NOT_FOUND')
            form.setError('wardId', { message: `ipPharmacy.errors.${code}` });
          else if (!applyApiError(form, e)) toast.error(ipErrorText(t, e));
        },
      },
    ),
  );
  const msg = (m?: string) => (m ? <FieldError>{t(m)}</FieldError> : null);
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.stores.add')}
      submitLabel={t('common.save')}
      pending={create.isPending}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field data-invalid={!!err.code}>
          <FieldLabel htmlFor={`${id}-c`}>{t('ipPharmacy.stores.cols.code')}</FieldLabel>
          <Input id={`${id}-c`} className="h-11 uppercase" autoFocus {...form.register('code')} />
          {msg(err.code?.message)}
        </Field>
        <Field data-invalid={!!err.name}>
          <FieldLabel htmlFor={`${id}-n`}>{t('ipPharmacy.stores.cols.name')}</FieldLabel>
          <Input id={`${id}-n`} className="h-11" {...form.register('name')} />
          {msg(err.name?.message)}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-t`}>{t('ipPharmacy.stores.cols.type')}</FieldLabel>
          <NativeSelect
            id={`${id}-t`}
            options={TYPES.map((x) => [x, t(`ipPharmacy.storeType.${x}`)])}
            {...form.register('type')}
          />
        </Field>
        {type === 'WARD' && (
          <Field data-invalid={!!err.wardId}>
            <FieldLabel htmlFor={`${id}-w`}>{t('ipPharmacy.stores.cols.ward')}</FieldLabel>
            <NativeSelect
              id={`${id}-w`}
              emptyLabel={t('ipPharmacy.stores.pickWard')}
              options={(wards.data?.items ?? []).map((w) => [w.id, `${w.code} · ${w.name}`])}
              {...form.register('wardId')}
            />
            {msg(err.wardId?.message)}
          </Field>
        )}
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" className="size-5" {...form.register('hasControlled')} />
        {t('ipPharmacy.stores.holdsControlled')}
      </label>
    </FormDialog>
  );
}

function TransferDialog({ stores, onClose }: { stores: PharmacyStore[]; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const transfer = useCreatePharmacyTransfer();
  const [key, setKey] = useState(newKey);
  const active = stores.filter((s) => s.isActive);
  const [fromStoreId, setFrom] = useState(active.find((s) => s.isMain)?.id ?? '');
  const [toStoreId, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState('');
  const [lines, setLines] = useState<Record<string, { name: string; qty: number }>>({});
  const [error, setError] = useState<string>();
  const found = useListStockItems(
    { search: search.trim(), active: 'true', pageSize: 20 },
    { query: { enabled: search.trim().length >= 2 } },
  );
  const options = (found.data?.items ?? [])
    .filter((i) => !(i.id in lines))
    .map((i): [string, string] => [i.id, `${i.name} (${i.code})`]);
  const chosen = Object.entries(lines).filter(([, l]) => l.qty > 0);
  const submit = () => {
    if (!fromStoreId || !toStoreId) return setError(t('ipPharmacy.transfer.e.stores'));
    if (fromStoreId === toStoreId) return setError(t('ipPharmacy.errors.SAME_STORE'));
    if (chosen.length === 0) return setError(t('ipPharmacy.wardStock.noLines'));
    transfer.mutate(
      {
        headers: { 'Idempotency-Key': key },
        data: { fromStoreId, toStoreId, lines: chosen.map(([itemId, l]) => ({ itemId, qty: l.qty })) },
      },
      {
        onSuccess: (i) => {
          toast.success(t('ipPharmacy.transfer.done', { no: i.indentNo }));
          void invalidatePharmacyIp(queryClient);
          void navigate(`/pharmacy/indents/${i.id}`);
        },
        onError: (err) => {
          if (problemCode(err)) setKey(newKey());
          toast.error(ipErrorText(t, err));
        },
      },
    );
  };
  const storeOptions = active.map((s): [string, string] => [s.id, `${s.code} · ${s.name}`]);
  return (
    <FormDialog
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.transfer.title')}
      description={t('ipPharmacy.transfer.description')}
      submitLabel={t('ipPharmacy.transfer.button')}
      pending={transfer.isPending}
      onSubmit={submit}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-f`}>{t('ipPharmacy.transfer.from')}</FieldLabel>
          <NativeSelect
            id={`${id}-f`}
            value={fromStoreId}
            emptyLabel="—"
            onChange={(e) => setFrom(e.target.value)}
            options={storeOptions}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-t`}>{t('ipPharmacy.transfer.to')}</FieldLabel>
          <NativeSelect
            id={`${id}-t`}
            value={toStoreId}
            emptyLabel="—"
            onChange={(e) => setTo(e.target.value)}
            options={storeOptions}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-s`}>{t('ipPharmacy.wardStock.search')}</FieldLabel>
          <Input id={`${id}-s`} className="h-11" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
        <div className="flex items-end gap-2">
          <Field className="flex-1">
            <FieldLabel htmlFor={`${id}-a`}>{t('ipPharmacy.wardStock.addDrug')}</FieldLabel>
            <NativeSelect
              id={`${id}-a`}
              value={add}
              emptyLabel={t('ipPharmacy.verify.pickItem')}
              onChange={(e) => setAdd(e.target.value)}
              options={options}
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={!add}
            onClick={() => {
              const name = options.find(([v]) => v === add)?.[1] ?? add;
              setLines((l) => ({ ...l, [add]: { name, qty: 1 } }));
              setAdd('');
              setError(undefined);
            }}
          >
            {t('ipPharmacy.wardStock.add')}
          </Button>
        </div>
      </div>
      <ul className="divide-y rounded-md border">
        {Object.entries(lines).map(([itemId, l]) => (
          <li key={itemId} className="flex items-center gap-3 px-3 py-2">
            <span className="flex-1">{l.name}</span>
            <QtyInput
              label={t('ipPharmacy.wardStock.qtyFor', { drug: l.name })}
              value={l.qty}
              min={0}
              onChange={(n) => setLines((s) => ({ ...s, [itemId]: { ...l, qty: Math.max(0, n) } }))}
            />
          </li>
        ))}
      </ul>
      {error && <FieldError>{error}</FieldError>}
    </FormDialog>
  );
}
