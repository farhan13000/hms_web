import { useQueryClient } from '@tanstack/react-query';
import { BookLock, Printer, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'sonner';
import { useGetHospitalProfile } from '@/api/generated/masters-hospital/masters-hospital';
import type { PharmacyControlledRegister, PharmacyStore } from '@/api/generated/model';
import {
  useListPharmacyStores,
  usePharmacyControlledRegister,
  useRecordPharmacyWastage,
} from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { useListStockBalances } from '@/api/generated/stock/stock';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { addDays, showDate, todayIST } from '@/features/opd/utils';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FormDialog, QtyInput, WitnessFields, type WitnessValue } from './components';
import { invalidatePharmacyIp, ipErrorText, problemCode } from './utils';

const TYPES = ['H1', 'X', 'NDPS'] as const;
type RegisterType = (typeof TYPES)[number];

/**
 * /pharmacy/registers: the Schedule H1, Schedule X and NDPS registers, read from the stock ledger with the running
 * balance per store and drug (it always equals the stock). Filter by store and dates; print A4 landscape for the
 * drug inspector. Broken or spoilt controlled drugs are written off here with a witness.
 */
export function RegistersPage() {
  const { t } = useTranslation();
  const id = useId();
  const [params, setParams] = useSearchParams();
  const today = todayIST();
  const type = (TYPES as readonly string[]).includes(params.get('type') ?? '')
    ? (params.get('type') as RegisterType)
    : 'NDPS';
  const from = params.get('from') ?? addDays(today, -30);
  const to = params.get('to') ?? today;
  const storeId = params.get('storeId') ?? '';
  const badRange = from > to;
  const stores = useListPharmacyStores({});
  const register = usePharmacyControlledRegister(
    type,
    { from, to, ...(storeId ? { storeId } : {}) },
    { query: { enabled: !badRange } },
  );
  const hospital = useGetHospitalProfile({ query: { staleTime: 5 * 60_000, retry: false } });
  const contentRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef,
    pageStyle: '@page { size: A4 landscape; margin: 10mm; }',
    documentTitle: `${type} register ${from} to ${to}`,
  });
  const [wasting, setWasting] = useState(false);
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const entries = register.data?.entries ?? [];
  const storeName = stores.data?.items.find((s) => s.id === storeId)?.name;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('ipPharmacy.registers.title')}
        description={t('ipPharmacy.registers.description')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Can permission="pharmacy.ip.dispense">
              <Button variant="outline" className="min-h-11" onClick={() => setWasting(true)}>
                <Trash2 aria-hidden />
                {t('ipPharmacy.wastage.button')}
              </Button>
            </Can>
            <Button
              className="min-h-11"
              variant="outline"
              disabled={entries.length === 0}
              onClick={() => print()}
            >
              <Printer aria-hidden />
              {t('ipPharmacy.registers.print')}
            </Button>
          </div>
        }
      />
      <nav aria-label={t('ipPharmacy.registers.title')} className="flex gap-1 border-b">
        {TYPES.map((x) => (
          <button
            key={x}
            type="button"
            aria-current={type === x ? 'page' : undefined}
            onClick={() => set('type', x)}
            className={cn(
              'inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-medium',
              type === x ? 'border-pharmacy text-foreground' : 'border-transparent text-muted-foreground',
            )}
          >
            {t(`ipPharmacy.registers.tab.${x}`)}
          </button>
        ))}
      </nav>
      <div className="grid max-w-3xl gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor={`${id}-store`}>{t('ipPharmacy.registers.store')}</FieldLabel>
          <NativeSelect
            id={`${id}-store`}
            value={storeId}
            emptyLabel={t('ipPharmacy.registers.allStores')}
            onChange={(e) => set('storeId', e.target.value)}
            options={(stores.data?.items ?? []).map((s) => [s.id, `${s.code} · ${s.name}`])}
          />
        </Field>
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor={`${id}-from`}>{t('billing.list.from')}</FieldLabel>
          <Input
            id={`${id}-from`}
            type="date"
            className="h-11"
            value={from}
            onChange={(e) => set('from', e.target.value)}
          />
        </Field>
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor={`${id}-to`}>{t('billing.list.to')}</FieldLabel>
          <Input
            id={`${id}-to`}
            type="date"
            className="h-11"
            value={to}
            onChange={(e) => set('to', e.target.value)}
          />
        </Field>
      </div>
      {badRange ? (
        <p role="alert" className="text-sm text-destructive">
          {t('billing.list.badRange')}
        </p>
      ) : register.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : register.isError ? (
        <ErrorState error={register.error} onRetry={() => void register.refetch()} />
      ) : entries.length === 0 ? (
        <EmptyState icon={BookLock} title={t('ipPharmacy.registers.none')} />
      ) : (
        <div className="overflow-x-auto">
          <RegisterTable entries={entries} />
        </div>
      )}
      <div className="hidden">
        <div ref={contentRef} className="space-y-2 text-[10px] text-black">
          <p className="text-center text-sm font-bold">{hospital.data?.name ?? t('app.fullName')}</p>
          {hospital.data?.address && <p className="text-center">{hospital.data.address}</p>}
          <p className="text-center font-semibold uppercase">
            {t('ipPharmacy.registers.printTitle', {
              type: t(`ipPharmacy.registers.tab.${type}`),
              from: showDate(from),
              to: showDate(to),
            })}
            {storeName && ` · ${storeName}`}
          </p>
          <RegisterTable entries={entries} print />
        </div>
      </div>
      {wasting && <WastageDialog stores={stores.data?.items ?? []} onClose={() => setWasting(false)} />}
    </div>
  );
}

function RegisterTable({
  entries,
  print,
}: {
  entries: PharmacyControlledRegister['entries'];
  print?: boolean;
}) {
  const { t } = useTranslation();
  const cell = print ? 'border border-black px-1 py-0.5 align-top' : 'border-b px-2 py-2 align-top';
  const head = print
    ? 'border border-black px-1 py-0.5 text-left'
    : 'border-b bg-muted/50 px-2 py-2 text-left';
  return (
    <table className="w-full text-sm" aria-label={print ? undefined : t('ipPharmacy.registers.title')}>
      <thead>
        <tr>
          {(
            [
              'when',
              'store',
              'drug',
              'batch',
              'movement',
              'patient',
              'prescriber',
              'in',
              'out',
              'balance',
              'sign',
            ] as const
          ).map((c) => (
            <th key={c} className={head}>
              {t(`ipPharmacy.registers.cols.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <td className={`${cell} whitespace-nowrap`}>{formatDateTime(e.at)}</td>
            <td className={cell}>{e.store.code}</td>
            <td className={cell}>{e.item.name}</td>
            <td className={`${cell} font-mono`}>{e.batchNo}</td>
            <td className={cell}>
              {t(`ipPharmacy.movement.${e.movement}`, { defaultValue: e.movement })}
              {e.remarks && <span className="block text-xs">{e.remarks}</span>}
            </td>
            <td className={cell}>
              {e.patientName ?? '—'}
              {e.ward && <span className="block text-xs">{e.ward}</span>}
            </td>
            <td className={cell}>
              {e.prescriberName ?? ''}
              {e.prescriberRegNo && <span className="block text-xs">{e.prescriberRegNo}</span>}
            </td>
            <td className={`${cell} text-right`}>{e.qtyIn || ''}</td>
            <td className={`${cell} text-right`}>{e.qtyOut || ''}</td>
            <td className={`${cell} text-right font-semibold`}>{e.balance}</td>
            <td className={cell}>
              {e.signBy.name}
              {e.witness && (
                <span className="block text-xs">
                  {t('ipPharmacy.registers.witness', { name: e.witness.name })}
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WastageDialog({ stores, onClose }: { stores: PharmacyStore[]; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const waste = useRecordPharmacyWastage();
  const [storeId, setStoreId] = useState(stores.find((s) => s.isMain)?.id ?? stores[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [batchId, setBatchId] = useState('');
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState('');
  const [witness, setWitness] = useState<WitnessValue>({ username: '', password: '' });
  const [error, setError] = useState<string>();
  const [witnessError, setWitnessError] = useState<string>();
  const balances = useListStockBalances(
    { storeId, search: search.trim(), pageSize: 20 },
    { query: { enabled: !!storeId && search.trim().length >= 2 } },
  );
  const batches = (balances.data?.items ?? [])
    .filter((s) => s.item.schedule === 'X' || s.item.schedule === 'NDPS')
    .flatMap((s) =>
      s.batches.map((b): [string, string] => [
        b.batchId,
        `${s.item.name} · ${b.batchNo} · ${formatDate(b.expiry)} · ${b.qty}`,
      ]),
    );
  const submit = () => {
    if (!batchId || qty < 1 || reason.trim().length < 3) {
      setError(t('ipPharmacy.wastage.required'));
      return;
    }
    if (!witness.username.trim() || !witness.password) {
      setWitnessError(t('ipPharmacy.witness.required'));
      return;
    }
    waste.mutate(
      {
        data: {
          storeId,
          batchId,
          qty,
          reason: reason.trim(),
          witness: { ...witness, username: witness.username.trim() },
        },
      },
      {
        onSuccess: (r) => {
          toast.success(t('ipPharmacy.wastage.done', { balance: r.balanceAfter }));
          void invalidatePharmacyIp(queryClient);
          onClose();
        },
        onError: (err) => {
          const code = problemCode(err);
          if (code === 'WITNESS_INVALID' || code === 'SAME_PERSON') setWitnessError(ipErrorText(t, err));
          else setError(ipErrorText(t, err));
        },
      },
    );
  };
  return (
    <FormDialog
      open
      wide
      onOpenChange={(open) => !open && onClose()}
      title={t('ipPharmacy.wastage.title')}
      description={t('ipPharmacy.wastage.description')}
      submitLabel={t('ipPharmacy.wastage.record')}
      pending={waste.isPending}
      onSubmit={submit}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-st`}>{t('ipPharmacy.registers.store')}</FieldLabel>
          <NativeSelect
            id={`${id}-st`}
            value={storeId}
            onChange={(e) => {
              setStoreId(e.target.value);
              setBatchId('');
            }}
            options={stores.map((s) => [s.id, `${s.code} · ${s.name}`])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-s`}>{t('ipPharmacy.wardStock.search')}</FieldLabel>
          <Input id={`${id}-s`} className="h-11" value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor={`${id}-b`}>{t('ipPharmacy.wastage.batch')}</FieldLabel>
          <NativeSelect
            id={`${id}-b`}
            value={batchId}
            emptyLabel={t('ipPharmacy.wastage.pickBatch')}
            onChange={(e) => {
              setBatchId(e.target.value);
              setError(undefined);
            }}
            options={batches}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-q`}>{t('ipPharmacy.issue.qty')}</FieldLabel>
          <QtyInput id={`${id}-q`} label={t('ipPharmacy.issue.qty')} value={qty} min={1} onChange={setQty} />
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor={`${id}-r`}>{t('ipPharmacy.ward.reason')}</FieldLabel>
          <Textarea id={`${id}-r`} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      {error && <FieldError>{error}</FieldError>}
      <WitnessFields value={witness} onChange={setWitness} error={witnessError} />
    </FormDialog>
  );
}
