import { Camera, Search } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addOtConsumption, addOtImplant, uploadOtImplantSticker, useListOtTheatres } from '@/api/generated/ot/ot';
import type { OtCase, OtImplantInput } from '@/api/generated/model';
import { useListStockBalances } from '@/api/generated/stock/stock';
import { usePermission } from '@/auth/usePermission';
import { PasswordInput } from '@/components/hms/PasswordInput';
import { ScanInput } from '@/components/hms/ScanInput';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/format';
import { useOtAction } from './useOtAction';
import { num } from './utils';

const newKey = () => crypto.randomUUID();

/**
 * Implants (BR-12) and consumables, both taken out of the theatre's OT store and charged once. An implant is scanned
 * with its lot (and serial); typing it in by hand needs a second person's sign-in as witness. A photo of the sticker
 * can be added afterwards. Each save carries its own Idempotency-Key, so a double tap never charges twice.
 */
export function ImplantsPanel({ c }: { c: OtCase }) {
  const theatres = useListOtTheatres({});
  const storeId = theatres.data?.find((x) => x.id === c.theatre?.id)?.store?.id ?? '';
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ImplantSection c={c} storeId={storeId} />
      <ConsumablesSection c={c} storeId={storeId} />
    </div>
  );
}

function ImplantSection({ c, storeId }: { c: OtCase; storeId: string }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.nursing');
  const { busy, run } = useOtAction();
  const [key, setKey] = useState(newKey);
  const [scan, setScan] = useState('');
  const [manual, setManual] = useState(false);
  const [itemId, setItemId] = useState('');
  const [find, setFind] = useState('');
  const [lot, setLot] = useState('');
  const [serial, setSerial] = useState('');
  const [witness, setWitness] = useState({ username: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [stickerFor, setStickerFor] = useState<string | null>(null);
  const stock = useListStockBalances(
    { storeId, search: find.trim(), pageSize: 20 },
    { query: { enabled: manual && !!storeId && find.trim().length >= 2 } },
  );
  const open = c.status === 'IN_OT' && !c.checklists.some((x) => x.stage === 'SIGN_OUT');

  const reset = () => {
    setScan('');
    setItemId('');
    setFind('');
    setLot('');
    setSerial('');
    setWitness({ username: '', password: '' });
    setKey(newKey());
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (manual ? !itemId : !scan) return setError(t('ot.implants.errors.item'));
    if (!lot.trim()) return setError(t('ot.implants.errors.lot'));
    if (manual && (!witness.username.trim() || !witness.password)) return setError(t('ot.implants.errors.witness'));
    setError(null);
    const body: OtImplantInput = {
      ...(manual ? { itemId, manual: true, witness: { username: witness.username.trim(), password: witness.password } } : { scan }),
      lot: lot.trim(),
      ...(serial.trim() ? { serial: serial.trim() } : {}),
    };
    if (await run(() => addOtImplant(c.id, { 'Idempotency-Key': key }, body), t('ot.implants.saved'))) reset();
  };

  const onSticker = (file: File | undefined) => {
    const implantId = stickerFor;
    setStickerFor(null);
    if (!file || !implantId) return;
    if (file.type !== 'image/jpeg') return setError(t('ot.implants.errors.jpeg'));
    void run(() => uploadOtImplantSticker(c.id, implantId, file), t('ot.implants.stickerSaved'));
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.implants.title')}>
      <h2 className="text-lg font-semibold">{t('ot.implants.title')}</h2>
      {c.implants.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ot.implants.none')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {c.implants.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{i.item.name}</span> <span className="font-mono">{i.item.code}</span>
                <br />
                {t('ot.implants.lotSerial', { lot: i.lot, serial: i.serial ?? '—' })}
                {i.manual && ` · ${t('ot.implants.manualBy', { name: i.verifiedBy?.name ?? '' })}`}
                {i.consignment && ` · ${t('ot.implants.consignment')}`}
                <br />
                <span className="text-muted-foreground">
                  {i.by.name} · {formatDateTime(i.at)}
                </span>
              </span>
              {i.stickerUrl ? (
                <a href={i.stickerUrl} target="_blank" rel="noreferrer" className="text-sm underline">
                  {t('ot.implants.sticker')}
                </a>
              ) : (
                can && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => {
                      setStickerFor(i.id);
                      fileRef.current?.click();
                    }}
                  >
                    <Camera aria-hidden />
                    {t('ot.implants.addSticker')}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg"
        capture="environment"
        className="hidden"
        aria-label={t('ot.implants.addSticker')}
        onChange={(e) => {
          onSticker(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {can && open && (
        <form onSubmit={(e) => void save(e)} className="space-y-3 border-t pt-3" noValidate aria-label={t('ot.implants.add')}>
          <label className="flex min-h-11 items-center gap-2">
            <Checkbox
              checked={manual}
              onCheckedChange={(x) => {
                setManual(x === true);
                setScan('');
                setItemId('');
              }}
            />
            {t('ot.implants.manual')}
          </label>
          {!manual ? (
            <ScanInput
              label={t('ot.implants.scan')}
              onScan={setScan}
              state={scan ? { tone: 'ok', message: t('ot.implants.scanned', { code: scan }) } : null}
            />
          ) : (
            <Field>
              <FieldLabel htmlFor={`${id}-find`}>{t('ot.implants.findItem')}</FieldLabel>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input id={`${id}-find`} className="h-11 pl-9" value={find} onChange={(e) => setFind(e.target.value)} />
              </div>
              {!storeId && <p className="text-sm text-amber-800">{t('ot.implants.noStore')}</p>}
              <ul className="max-h-48 divide-y overflow-y-auto rounded-md border">
                {(stock.data?.items ?? []).map((s) => (
                  <li key={s.item.id}>
                    <button
                      type="button"
                      onClick={() => setItemId(s.item.id)}
                      aria-pressed={itemId === s.item.id}
                      className={`flex min-h-11 w-full justify-between px-3 text-left text-sm hover:bg-muted ${itemId === s.item.id ? 'bg-muted font-semibold' : ''}`}
                    >
                      <span>
                        {s.item.name} <span className="font-mono">{s.item.code}</span>
                      </span>
                      <span>{s.qty}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Field className="w-40 grow">
              <FieldLabel htmlFor={`${id}-lot`}>{t('ot.implants.lot')}</FieldLabel>
              <Input id={`${id}-lot`} className="h-11 font-mono" value={lot} onChange={(e) => setLot(e.target.value)} />
            </Field>
            <Field className="w-40 grow">
              <FieldLabel htmlFor={`${id}-serial`}>{t('ot.implants.serial')}</FieldLabel>
              <Input id={`${id}-serial`} className="h-11 font-mono" value={serial} onChange={(e) => setSerial(e.target.value)} />
            </Field>
          </div>
          {manual && (
            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">{t('ot.implants.witness')}</legend>
              <p className="text-sm text-muted-foreground">{t('ot.implants.witnessHint')}</p>
              <div className="flex flex-wrap gap-2">
                <Field className="w-44 grow">
                  <FieldLabel htmlFor={`${id}-wu`}>{t('ot.implants.witnessUser')}</FieldLabel>
                  <Input
                    id={`${id}-wu`}
                    className="h-11"
                    autoComplete="off"
                    value={witness.username}
                    onChange={(e) => setWitness((w) => ({ ...w, username: e.target.value }))}
                  />
                </Field>
                <Field className="w-44 grow">
                  <FieldLabel htmlFor={`${id}-wp`}>{t('ot.implants.witnessPassword')}</FieldLabel>
                  <PasswordInput
                    id={`${id}-wp`}
                    autoComplete="off"
                    value={witness.password}
                    onChange={(e) => setWitness((w) => ({ ...w, password: e.target.value }))}
                  />
                </Field>
              </div>
            </fieldset>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={busy}>
            {busy ? t('common.saving') : t('ot.implants.save')}
          </Button>
        </form>
      )}
    </section>
  );
}

function ConsumablesSection({ c, storeId }: { c: OtCase; storeId: string }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.nursing');
  const { busy, run } = useOtAction();
  const [key, setKey] = useState(newKey);
  const [find, setFind] = useState('');
  const [itemId, setItemId] = useState('');
  const [qty, setQty] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const open = ['IN_OT', 'PACU'].includes(c.status);
  const stock = useListStockBalances(
    { storeId, search: find.trim(), pageSize: 20 },
    { query: { enabled: can && open && !!storeId && find.trim().length >= 2 } },
  );
  const chosen = stock.data?.items.find((s) => s.item.id === itemId);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = num(qty);
    if (!itemId) return setError(t('ot.consumables.errors.item'));
    if (n === undefined || n <= 0) return setError(t('ot.consumables.errors.qty'));
    setError(null);
    const ok = await run(
      () => addOtConsumption(c.id, { 'Idempotency-Key': key }, { itemId, qty: Math.round(n) }),
      t('ot.consumables.saved'),
    );
    if (ok) {
      setItemId('');
      setFind('');
      setQty('1');
      setKey(newKey());
    }
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-label={t('ot.consumables.title')}>
      <h2 className="text-lg font-semibold">{t('ot.consumables.title')}</h2>
      {c.consumption.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ot.consumables.none')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {c.consumption.map((x) => (
            <li key={x.id} className="flex justify-between gap-2 py-1.5">
              <span>
                {x.item.name} <span className="font-mono">{x.item.code}</span>
              </span>
              <span className="tabular-nums">× {x.qty}</span>
            </li>
          ))}
        </ul>
      )}
      {can && open && (
        <form onSubmit={(e) => void save(e)} className="space-y-2 border-t pt-3" noValidate aria-label={t('ot.consumables.add')}>
          {!storeId && <p className="text-sm text-amber-800">{t('ot.implants.noStore')}</p>}
          <Field>
            <FieldLabel htmlFor={`${id}-find`}>{t('ot.consumables.find')}</FieldLabel>
            <Input id={`${id}-find`} className="h-11" value={find} onChange={(e) => setFind(e.target.value)} />
          </Field>
          {!chosen && (stock.data?.items.length ?? 0) > 0 && (
            <ul className="max-h-48 divide-y overflow-y-auto rounded-md border">
              {stock.data?.items.map((s) => (
                <li key={s.item.id}>
                  <button
                    type="button"
                    onClick={() => setItemId(s.item.id)}
                    className="flex min-h-11 w-full justify-between px-3 text-left text-sm hover:bg-muted"
                  >
                    <span>{s.item.name}</span>
                    <span>
                      {s.qty} {s.item.unit}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {chosen && (
            <p className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{chosen.item.name}</span>
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setItemId('')}>
                {t('ot.request.change')}
              </Button>
            </p>
          )}
          <Field className="w-32">
            <FieldLabel htmlFor={`${id}-qty`}>{t('ot.consumables.qty')}</FieldLabel>
            <Input id={`${id}-qty`} inputMode="numeric" className="h-11" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={busy}>
            {busy ? t('common.saving') : t('ot.consumables.save')}
          </Button>
        </form>
      )}
    </section>
  );
}
