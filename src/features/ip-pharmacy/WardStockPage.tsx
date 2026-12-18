import { useQueryClient } from '@tanstack/react-query';
import { Boxes, ClipboardPlus, Hand, Save } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import type { PharmacyParLevels, PharmacyStore } from '@/api/generated/model';
import { useNursingWardOverview } from '@/api/generated/nursing/nursing';
import {
  useCreatePharmacyIndent,
  useCreatePharmacyIndentFromPar,
  useListPharmacyIndents,
  useListPharmacyStores,
  usePharmacyParLevels,
  useRecordPharmacyWardUse,
  useSetPharmacyParLevels,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { useListStockItems } from '@/api/generated/stock/stock';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { FormDialog, QtyInput } from './components';
import { INDENT_TONE, invalidatePharmacyIp, ipErrorText, newKey, problemCode } from './utils';

const STORE_KEY = 'hms.pharmacy.store';

/**
 * /pharmacy/ward-stock: a ward's (or OT / ICU / ER) floor-stock store. Shows what is on hand against the par level,
 * raises an indent (by hand or "top up to par"), records a unit given from floor stock (charged to the patient when
 * one is chosen) and lists the store's recent indents.
 */
export function WardStockPage() {
  const { t } = useTranslation();
  const id = useId();
  const stores = useListPharmacyStores({ active: 'true' });
  const subStores = (stores.data?.items ?? []).filter((s) => !s.isMain);
  const [storeId, setStoreId] = useState(() => localStorage.getItem(STORE_KEY) ?? '');
  const store = subStores.find((s) => s.id === storeId) ?? subStores[0];

  const pick = (next: string) => {
    setStoreId(next);
    localStorage.setItem(STORE_KEY, next);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('ipPharmacy.wardStock.title')}
        description={t('ipPharmacy.wardStock.description')}
      />
      {stores.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : stores.isError ? (
        <ErrorState error={stores.error} onRetry={() => void stores.refetch()} />
      ) : !store ? (
        <EmptyState
          icon={Boxes}
          title={t('ipPharmacy.wardStock.noStores')}
          action={
            <Link to="/pharmacy/stores" className="underline">
              {t('ipPharmacy.stores.title')}
            </Link>
          }
        />
      ) : (
        <>
          <Field className="w-full sm:w-80">
            <FieldLabel htmlFor={`${id}-store`}>{t('ipPharmacy.wardStock.store')}</FieldLabel>
            <NativeSelect
              id={`${id}-store`}
              value={store.id}
              onChange={(e) => pick(e.target.value)}
              options={subStores.map((s) => [s.id, `${s.code} · ${s.name}`])}
            />
          </Field>
          <StoreView store={store} key={store.id} />
        </>
      )}
    </div>
  );
}

function StoreView({ store }: { store: PharmacyStore }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const par = usePharmacyParLevels(store.id);
  const recent = useListPharmacyIndents({ storeId: store.id, pageSize: 10 });
  const fromPar = useCreatePharmacyIndentFromPar();
  const [parKey, setParKey] = useState(newKey);
  const [indenting, setIndenting] = useState(false);
  const [using, setUsing] = useState(false);
  const [editPar, setEditPar] = useState(false);

  const topUp = () =>
    fromPar.mutate(
      { headers: { 'Idempotency-Key': parKey }, data: { toStoreId: store.id } },
      {
        onSuccess: (i) => {
          toast.success(t('ipPharmacy.wardStock.indentRaised', { no: i.indentNo }));
          setParKey(newKey());
          void invalidatePharmacyIp(queryClient);
        },
        onError: (err) => {
          if (problemCode(err)) setParKey(newKey());
          toast.error(ipErrorText(t, err));
        },
      },
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {has('pharmacy.indent.create') && (
          <>
            <Button className="min-h-11" disabled={fromPar.isPending} onClick={topUp}>
              <ClipboardPlus aria-hidden />
              {t('ipPharmacy.wardStock.fromPar')}
            </Button>
            <Button variant="outline" className="min-h-11" onClick={() => setIndenting(true)}>
              {t('ipPharmacy.wardStock.newIndent')}
            </Button>
            <Button variant="outline" className="min-h-11" onClick={() => setEditPar((v) => !v)}>
              {editPar ? t('ipPharmacy.wardStock.doneEditing') : t('ipPharmacy.wardStock.editPar')}
            </Button>
          </>
        )}
        {store.type === 'WARD' && has('pharmacy.ward.use') && (
          <Button variant="outline" className="min-h-11" onClick={() => setUsing(true)}>
            <Hand aria-hidden />
            {t('ipPharmacy.wardStock.use')}
          </Button>
        )}
      </div>
      {par.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : par.isError ? (
        <ErrorState error={par.error} onRetry={() => void par.refetch()} />
      ) : editPar ? (
        <ParEditor store={store} par={par.data} onDone={() => setEditPar(false)} />
      ) : par.data.items.length === 0 ? (
        <EmptyState icon={Boxes} title={t('ipPharmacy.wardStock.noPar')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                {(['drug', 'onHand', 'par', 'shortfall'] as const).map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">
                    {t(`ipPharmacy.wardStock.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {par.data.items.map((p) => (
                <tr key={p.item.id}>
                  <td className="px-3 py-2">
                    {p.item.name} <span className="text-muted-foreground">({p.item.unit})</span>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{p.onHand}</td>
                  <td className="px-3 py-2 tabular-nums">{p.parQty}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {p.shortfall > 0 ? <StatusBadge tone="warning">{p.shortfall}</StatusBadge> : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section aria-label={t('ipPharmacy.wardStock.recent')} className="space-y-2">
        <h2 className="font-semibold">{t('ipPharmacy.wardStock.recent')}</h2>
        {recent.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : recent.isError ? (
          <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />
        ) : recent.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('ipPharmacy.indents.none')}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {recent.data.items.map((i) => (
              <li key={i.id} className="flex min-h-11 flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <Link to={`/pharmacy/indents/${i.id}`} className="font-mono underline">
                  {i.indentNo}
                </Link>
                <span>{t(`ipPharmacy.type.${i.type}`)}</span>
                <span className="text-muted-foreground">{formatDateTime(i.raisedAt)}</span>
                <StatusBadge tone={INDENT_TONE[i.status] ?? 'neutral'}>
                  {t(`ipPharmacy.status.${i.status}`)}
                </StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </section>
      {indenting && <IndentDialog store={store} par={par.data} onClose={() => setIndenting(false)} />}
      {using && <WardUseDialog store={store} par={par.data} onClose={() => setUsing(false)} />}
    </div>
  );
}

/** Choose a drug: the store's par list, plus a search of all items for those who may see the stock list. */
function useItemOptions(par: PharmacyParLevels | undefined, search: string) {
  const has = usePermissions();
  const found = useListStockItems(
    { search: search.trim(), active: 'true', pageSize: 20 },
    { query: { enabled: has('stock.view') && search.trim().length >= 2 } },
  );
  return useMemo(() => {
    const out = new Map<string, string>();
    for (const p of par?.items ?? []) out.set(p.item.id, `${p.item.name} (${p.item.unit})`);
    for (const i of found.data?.items ?? []) if (!out.has(i.id)) out.set(i.id, `${i.name} (${i.code})`);
    return [...out.entries()];
  }, [par, found.data]);
}

function ParEditor({
  store,
  par,
  onDone,
}: {
  store: PharmacyStore;
  par: PharmacyParLevels;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const save = useSetPharmacyParLevels();
  const [levels, setLevels] = useState<Record<string, number>>(() =>
    Object.fromEntries(par.items.map((p) => [p.item.id, p.parQty])),
  );
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState('');
  const options = useItemOptions(par, search);
  const names = new Map(options);
  const submit = () =>
    save.mutate(
      {
        id: store.id,
        data: { items: Object.entries(levels).map(([itemId, parQty]) => ({ itemId, parQty })) },
      },
      {
        onSuccess: () => {
          toast.success(t('ipPharmacy.wardStock.parSaved'));
          void invalidatePharmacyIp(queryClient);
          onDone();
        },
        onError: (err) => toast.error(ipErrorText(t, err)),
      },
    );
  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field className="w-56">
          <FieldLabel htmlFor={`${id}-s`}>{t('ipPharmacy.wardStock.search')}</FieldLabel>
          <Input id={`${id}-s`} className="h-11" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
        <Field className="w-72">
          <FieldLabel htmlFor={`${id}-a`}>{t('ipPharmacy.wardStock.addDrug')}</FieldLabel>
          <NativeSelect
            id={`${id}-a`}
            value={add}
            emptyLabel={t('ipPharmacy.verify.pickItem')}
            onChange={(e) => setAdd(e.target.value)}
            options={options.filter(([itemId]) => !(itemId in levels))}
          />
        </Field>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={!add}
          onClick={() => {
            setLevels((l) => ({ ...l, [add]: 1 }));
            setAdd('');
          }}
        >
          {t('ipPharmacy.wardStock.add')}
        </Button>
      </div>
      <ul className="divide-y rounded-md border">
        {Object.entries(levels).map(([itemId, qty]) => (
          <li key={itemId} className="flex items-center gap-3 px-3 py-2">
            <span className="flex-1">{names.get(itemId) ?? itemId}</span>
            <QtyInput
              label={t('ipPharmacy.wardStock.parFor', { drug: names.get(itemId) ?? '' })}
              value={qty}
              min={0}
              onChange={(n) => setLevels((l) => ({ ...l, [itemId]: Math.max(0, n) }))}
            />
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{t('ipPharmacy.wardStock.parHint')}</p>
      <Button
        className="min-h-11"
        disabled={save.isPending || Object.keys(levels).length === 0}
        onClick={submit}
      >
        <Save aria-hidden />
        {save.isPending ? t('common.saving') : t('common.save')}
      </Button>
    </div>
  );
}

function IndentDialog({
  store,
  par,
  onClose,
}: {
  store: PharmacyStore;
  par: PharmacyParLevels | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreatePharmacyIndent();
  const [key, setKey] = useState(newKey);
  const [type, setType] = useState<'FLOOR_STOCK' | 'CRASH_CART'>('FLOOR_STOCK');
  const [priority, setPriority] = useState<'ROUTINE' | 'URGENT' | 'STAT'>('ROUTINE');
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      (par?.items ?? []).filter((p) => p.shortfall > 0).map((p) => [p.item.id, p.shortfall]),
    ),
  );
  const [add, setAdd] = useState('');
  const [error, setError] = useState<string>();
  const options = useItemOptions(par, search);
  const names = new Map(options);
  const chosen = Object.entries(lines).filter(([, n]) => n > 0);
  const submit = () => {
    if (chosen.length === 0) {
      setError(t('ipPharmacy.wardStock.noLines'));
      return;
    }
    create.mutate(
      {
        headers: { 'Idempotency-Key': key },
        data: {
          type,
          priority,
          toStoreId: store.id,
          lines: chosen.map(([itemId, qty]) => ({ itemId, qty })),
        },
      },
      {
        onSuccess: (i) => {
          toast.success(t('ipPharmacy.wardStock.indentRaised', { no: i.indentNo }));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (err) => {
          if (problemCode(err)) setKey(newKey());
          toast.error(ipErrorText(t, err));
        },
      },
    );
  };
  return (
    <FormDialog
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.wardStock.newIndent')}
      description={store.name}
      submitLabel={t('ipPharmacy.wardStock.raise')}
      pending={create.isPending}
      onSubmit={submit}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-t`}>{t('ipPharmacy.indents.type')}</FieldLabel>
          <NativeSelect
            id={`${id}-t`}
            value={type}
            onChange={(e) => setType(e.target.value as typeof type)}
            options={[
              ['FLOOR_STOCK', t('ipPharmacy.type.FLOOR_STOCK')],
              ['CRASH_CART', t('ipPharmacy.type.CRASH_CART')],
            ]}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-p`}>{t('ipPharmacy.wardStock.priority')}</FieldLabel>
          <NativeSelect
            id={`${id}-p`}
            value={priority}
            onChange={(e) => setPriority(e.target.value as typeof priority)}
            options={(['ROUTINE', 'URGENT', 'STAT'] as const).map((p) => [p, t(`ipPharmacy.priority.${p}`)])}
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
              options={options.filter(([itemId]) => !(itemId in lines))}
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={!add}
            onClick={() => {
              setLines((l) => ({ ...l, [add]: 1 }));
              setAdd('');
              setError(undefined);
            }}
          >
            {t('ipPharmacy.wardStock.add')}
          </Button>
        </div>
      </div>
      <ul className="divide-y rounded-md border">
        {Object.entries(lines).map(([itemId, qty]) => (
          <li key={itemId} className="flex items-center gap-3 px-3 py-2">
            <span className="flex-1">{names.get(itemId) ?? itemId}</span>
            <QtyInput
              label={t('ipPharmacy.wardStock.qtyFor', { drug: names.get(itemId) ?? '' })}
              value={qty}
              min={0}
              onChange={(n) => setLines((l) => ({ ...l, [itemId]: Math.max(0, n) }))}
            />
          </li>
        ))}
      </ul>
      {error && <FieldError>{error}</FieldError>}
    </FormDialog>
  );
}

function WardUseDialog({
  store,
  par,
  onClose,
}: {
  store: PharmacyStore;
  par: PharmacyParLevels | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const use = useRecordPharmacyWardUse();
  const [key, setKey] = useState(newKey);
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState(1);
  const [admissionId, setAdmissionId] = useState('');
  const [error, setError] = useState<string>();
  const patients = useNursingWardOverview(
    { wardId: store.ward?.id ?? '' },
    { query: { enabled: !!store.ward && has('nursing.view') } },
  );
  const submit = () => {
    if (!itemId || qty < 1) {
      setError(t('ipPharmacy.wardStock.useRequired'));
      return;
    }
    use.mutate(
      {
        headers: { 'Idempotency-Key': key },
        data: { storeId: store.id, itemId, qty, ...(admissionId ? { admissionId } : {}) },
      },
      {
        onSuccess: (r) => {
          toast.success(r.charged ? t('ipPharmacy.wardStock.usedCharged') : t('ipPharmacy.wardStock.used'));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (err) => {
          if (problemCode(err)) setKey(newKey());
          toast.error(ipErrorText(t, err));
        },
      },
    );
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.wardStock.use')}
      description={store.name}
      submitLabel={t('ipPharmacy.wardStock.record')}
      pending={use.isPending}
      onSubmit={submit}
    >
      <Field data-invalid={!!error && !itemId}>
        <FieldLabel htmlFor={`${id}-i`}>{t('ipPharmacy.wardStock.drug')}</FieldLabel>
        <NativeSelect
          id={`${id}-i`}
          value={itemId}
          emptyLabel={t('ipPharmacy.verify.pickItem')}
          onChange={(e) => {
            setItemId(e.target.value);
            setError(undefined);
          }}
          options={(par?.items ?? []).map((p) => [p.item.id, `${p.item.name} (${p.onHand} ${p.item.unit})`])}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-q`}>{t('ipPharmacy.issue.qty')}</FieldLabel>
        <QtyInput id={`${id}-q`} label={t('ipPharmacy.issue.qty')} value={qty} min={1} onChange={setQty} />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-p`}>{t('ipPharmacy.wardStock.patient')}</FieldLabel>
        <NativeSelect
          id={`${id}-p`}
          value={admissionId}
          emptyLabel={t('ipPharmacy.wardStock.noPatient')}
          onChange={(e) => setAdmissionId(e.target.value)}
          options={(patients.data?.items ?? []).map((p) => [
            p.admissionId,
            `${p.bed?.code ?? ''} · ${p.patient.fullName} · ${p.ipNo}`,
          ])}
        />
      </Field>
      {error && <FieldError>{error}</FieldError>}
    </FormDialog>
  );
}
