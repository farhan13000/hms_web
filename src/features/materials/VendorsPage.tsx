import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData } from '@tanstack/react-query';
import { BadgeCheck, Plus, ShieldAlert, Truck } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  createVendor,
  recordVendorGstCheck,
  setVendorStatus,
  updateVendor,
  useListVendors,
  verifyVendorBank,
} from '@/api/generated/materials/materials';
import type { ListVendorsStatus, Vendor } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { FormSheet, SheetForm } from '@/features/admin/masters/SheetForm';
import { applyApiError } from '@/lib/form-errors';
import { ListShell, MaterialsTabs, NativeSelect, Pager, Status } from './shared';
import { useMatAction } from './useMatAction';
import { invalidateMaterials } from './utils';
import { useQueryClient } from '@tanstack/react-query';

const PAGE = 20;

/** /procurement/vendors: vendor master with KYC (GSTIN, PAN, bank, MSME); what blocks a PO is shown per vendor. */
export function VendorsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | ListVendorsStatus>('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Vendor | 'new' | null>(null);
  const q = useListVendors(
    { search: search.trim() || undefined, status: status || undefined, page, pageSize: PAGE },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader
        title={t('materials.vendors.title')}
        description={t('materials.vendors.text')}
        actions={
          <Can permission="procurement.vendor.manage">
            <Button className="min-h-11" onClick={() => setOpen('new')}>
              <Plus aria-hidden />
              {t('materials.vendors.add')}
            </Button>
          </Can>
        }
      />
      <MaterialsTabs />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input
          className="h-11 max-w-sm"
          aria-label={t('common.search')}
          placeholder={t('materials.vendors.search')}
          value={search}
          autoFocus
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <NativeSelect
          className="w-48"
          label={t('materials.common.status')}
          value={status}
          onChange={(v) => {
            setStatus(v as ListVendorsStatus | '');
            setPage(1);
          }}
        >
          <option value="">{t('materials.common.allStatuses')}</option>
          {(['PENDING_KYC', 'ACTIVE', 'BLOCKED'] as const).map((s) => (
            <option key={s} value={s}>
              {t(`materials.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ListShell
        isLoading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        count={q.data?.items.length}
        empty={t('materials.vendors.empty')}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.common.name')}</TableHead>
              <TableHead>{t('materials.vendors.gstin')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
              <TableHead>{t('materials.vendors.compliance')}</TableHead>
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-medium">
                  {v.name}
                  {v.msmeType && <span className="ml-2 text-xs text-muted-foreground">MSME · {v.msmeType}</span>}
                </TableCell>
                <TableCell className="font-mono text-sm">{v.gstin ?? '—'}</TableCell>
                <TableCell>
                  <Status value={v.status} />
                </TableCell>
                <TableCell>
                  {v.compliance.length ? (
                    <span className="inline-flex items-center gap-1 text-sm text-red-700">
                      <ShieldAlert className="size-4" aria-hidden />
                      {v.compliance.join('; ')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
                      <BadgeCheck className="size-4" aria-hidden />
                      {t('materials.vendors.compliant')}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" className="min-h-11" onClick={() => setOpen(v)}>
                    {t('materials.common.open')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      <FormSheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open === 'new' ? (
          <VendorForm onDone={() => setOpen(null)} />
        ) : open ? (
          <VendorPanel vendor={open} onDone={() => setOpen(null)} />
        ) : null}
      </FormSheet>
    </div>
  );
}

/** A vendor's KYC state with its actions; Edit switches to the form. */
function VendorPanel({ vendor, onDone }: { vendor: Vendor; onDone: () => void }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [v, setV] = useState(vendor);
  const { busy, run } = useMatAction();
  if (editing) return <VendorForm vendor={v} onDone={onDone} />;
  const act = async (fn: () => Promise<Vendor>, done: string) => {
    const next = await run(fn, done);
    if (next) setV(next);
  };
  return (
    <div className="space-y-4 p-4">
      <div>
        <h2 className="text-lg font-semibold">{v.name}</h2>
        <p className="text-sm text-muted-foreground">{v.code ?? ''}</p>
      </div>
      <Status value={v.status} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t('materials.vendors.gstin')}</dt>
        <dd className="font-mono">
          {v.gstin ?? '—'} · {t(`materials.gst.${v.gstStatus}`)}
        </dd>
        <dt className="text-muted-foreground">{t('materials.vendors.pan')}</dt>
        <dd className="font-mono">{v.pan ?? '—'}</dd>
        <dt className="text-muted-foreground">{t('materials.vendors.bank')}</dt>
        <dd>
          {v.bank.accountNo ? `${v.bank.accountNo} · ${v.bank.ifsc ?? ''}` : '—'} ·{' '}
          {v.bank.verified ? t('materials.vendors.bankVerified') : t('materials.vendors.bankNotVerified')}
        </dd>
        <dt className="text-muted-foreground">MSME</dt>
        <dd>{v.msmeUdyam ? `${v.msmeUdyam} (${v.msmeType ?? ''})` : '—'}</dd>
        <dt className="text-muted-foreground">{t('materials.vendors.terms')}</dt>
        <dd>{t('materials.vendors.termsDays', { days: v.paymentTermsDays })}</dd>
      </dl>
      {v.compliance.length > 0 && (
        <div role="note" className="rounded-md bg-red-50 p-3 text-sm text-red-800">
          <p className="font-medium">{t('materials.vendors.blocksPo')}</p>
          <ul className="list-disc pl-5">
            {v.compliance.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Can permission="procurement.vendor.manage">
          <Button variant="outline" className="min-h-11" onClick={() => setEditing(true)}>
            {t('common.edit')}
          </Button>
          {v.gstin && (
            <>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => void act(() => recordVendorGstCheck(v.id, { status: 'ACTIVE' }), t('materials.vendors.gstRecorded'))}
              >
                {t('materials.vendors.gstActive')}
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() =>
                  void act(() => recordVendorGstCheck(v.id, { status: 'CANCELLED' }), t('materials.vendors.gstRecorded'))
                }
              >
                {t('materials.vendors.gstCancelled')}
              </Button>
            </>
          )}
        </Can>
        <Can permission="procurement.vendor.verify">
          {v.bank.accountNo && !v.bank.verified && (
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => void act(() => verifyVendorBank(v.id), t('materials.vendors.bankDone'))}
            >
              {t('materials.vendors.verifyBank')}
            </Button>
          )}
        </Can>
        <Can permission="procurement.vendor.manage">
          {v.status !== 'ACTIVE' && (
            <Button
              className="min-h-11"
              disabled={busy}
              onClick={() => void act(() => setVendorStatus(v.id, { status: 'ACTIVE' }), t('materials.vendors.activated'))}
            >
              {t('materials.vendors.activate')}
            </Button>
          )}
          {v.status !== 'BLOCKED' && (
            <Button variant="destructive" className="min-h-11" disabled={busy} onClick={() => setBlocking(true)}>
              {t('materials.vendors.block')}
            </Button>
          )}
        </Can>
      </div>
      <ReasonDialog
        open={blocking}
        onOpenChange={setBlocking}
        title={t('materials.vendors.blockTitle', { name: v.name })}
        confirmLabel={t('materials.vendors.block')}
        pending={busy}
        onConfirm={(reason) => {
          setBlocking(false);
          void act(() => setVendorStatus(v.id, { status: 'BLOCKED', reason }), t('materials.vendors.blocked'));
        }}
      />
      <Button variant="ghost" className="min-h-11" onClick={onDone}>
        {t('materials.common.close')}
      </Button>
    </div>
  );
}

const opt = (re: RegExp, key: string) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .refine((s) => s === '' || re.test(s), key);
const vendorSchema = z.object({
  name: z.string().trim().min(2, 'materials.validation.name'),
  gstin: opt(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/, 'materials.validation.gstin'),
  pan: opt(/^[A-Z]{5}\d{4}[A-Z]$/, 'materials.validation.pan'),
  msmeUdyam: opt(/^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/, 'materials.validation.udyam'),
  msmeType: z.enum(['', 'MICRO', 'SMALL', 'MEDIUM']),
  bankAccountNo: z
    .string()
    .trim()
    .refine((s) => s === '' || /^\d{6,18}$/.test(s), 'materials.validation.account'),
  bankIfsc: opt(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'materials.validation.ifsc'),
  bankName: z.string().trim(),
  paymentTermsDays: z.string().trim().regex(/^\d{1,3}$/, 'materials.validation.days'),
  phone: z
    .string()
    .trim()
    .refine((s) => s === '' || /^[6-9]\d{9}$/.test(s), 'materials.validation.mobile'),
  address: z.string().trim(),
});
type VendorValues = z.input<typeof vendorSchema>;

/** Add / edit a vendor. A new vendor starts PENDING_KYC; changing the bank account needs verification again. */
function VendorForm({ vendor, onDone }: { vendor?: Vendor; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<VendorValues, unknown, z.output<typeof vendorSchema>>({
    resolver: zodResolver(vendorSchema),
    defaultValues: {
      name: vendor?.name ?? '',
      gstin: vendor?.gstin ?? '',
      pan: vendor?.pan ?? '',
      msmeUdyam: vendor?.msmeUdyam ?? '',
      msmeType: vendor?.msmeType ?? '',
      bankAccountNo: '',
      bankIfsc: vendor?.bank.ifsc ?? '',
      bankName: vendor?.bank.name ?? '',
      paymentTermsDays: String(vendor?.paymentTermsDays ?? 30),
      phone: vendor?.phone ?? '',
      address: vendor?.address ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  const wMsmeType = useWatch({ control: form.control, name: 'msmeType' });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const bank =
      v.bankAccountNo && v.bankIfsc ? { accountNo: v.bankAccountNo, ifsc: v.bankIfsc, name: v.bankName || 'Bank' } : undefined;
    const common = {
      name: v.name,
      paymentTermsDays: Number(v.paymentTermsDays),
      ...(bank ? { bank } : {}),
    };
    try {
      if (vendor) {
        await updateVendor(vendor.id, {
          ...common,
          gstin: v.gstin || null,
          pan: v.pan || null,
          msmeUdyam: v.msmeUdyam || null,
          msmeType: v.msmeType || null,
          phone: v.phone || null,
          address: v.address || null,
        });
      } else {
        await createVendor({
          ...common,
          ...(v.gstin ? { gstin: v.gstin } : {}),
          ...(v.pan ? { pan: v.pan } : {}),
          ...(v.msmeUdyam ? { msmeUdyam: v.msmeUdyam } : {}),
          ...(v.msmeType ? { msmeType: v.msmeType } : {}),
          ...(v.phone ? { phone: v.phone } : {}),
          ...(v.address ? { address: v.address } : {}),
          licences: [],
        });
      }
      await invalidateMaterials(queryClient);
      onDone();
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { name: true, gstin: true, pan: true, msmeUdyam: true, paymentTermsDays: true, phone: true } }));
    }
  });
  const text = (name: keyof VendorValues, opts: { mono?: boolean; autoFocus?: boolean; hint?: string } = {}) => (
    <FormField id={`vendor-${name}`} label={t(`materials.vendors.f.${name}`)} error={errors[name]} hint={opts.hint}>
      <Input
        id={`vendor-${name}`}
        className={opts.mono ? 'h-11 font-mono uppercase' : 'h-11'}
        autoFocus={opts.autoFocus}
        aria-invalid={!!errors[name]}
        {...form.register(name)}
      />
    </FormField>
  );
  return (
    <SheetForm
      title={vendor ? t('materials.vendors.editTitle', { name: vendor.name }) : t('materials.vendors.add')}
      description={t('materials.vendors.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      {text('name', { autoFocus: true })}
      <div className="grid gap-4 sm:grid-cols-2">
        {text('gstin', { mono: true })}
        {text('pan', { mono: true })}
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        {text('msmeUdyam', { mono: true })}
        <FormField id="vendor-msmeType" label={t('materials.vendors.f.msmeType')}>
          <NativeSelect id="vendor-msmeType" value={wMsmeType} onChange={(x) => form.setValue('msmeType', x as VendorValues['msmeType'])}>
            <option value="">—</option>
            <option value="MICRO">MICRO</option>
            <option value="SMALL">SMALL</option>
            <option value="MEDIUM">MEDIUM</option>
          </NativeSelect>
        </FormField>
      </div>
      {text('bankAccountNo', { mono: true, hint: vendor ? t('materials.vendors.bankHint') : undefined })}
      <div className="grid gap-4 sm:grid-cols-2">
        {text('bankIfsc', { mono: true })}
        {text('bankName')}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {text('paymentTermsDays')}
        {text('phone')}
      </div>
      {text('address')}
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Truck className="size-4" aria-hidden />
        {t('materials.vendors.kycNote')}
      </p>
    </SheetForm>
  );
}
