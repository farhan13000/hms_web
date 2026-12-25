import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useListDepartments } from '@/api/generated/masters-departments/masters-departments';
import {
  approveMaterialsIndent,
  consumeMaterials,
  createDepartmentStore,
  createMaterialsIndent,
  issueMaterialsIndent,
  receiveMaterialsIssue,
  useGetMaterialsIndent,
  useListMaterialsIndents,
} from '@/api/generated/materials/materials';
import type { ListMaterialsIndentsStatus, MaterialsIndent, MaterialsIndentIssuesItem } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { ItemPicker, ListShell, MaterialsTabs, NativeSelect, Pager, Status, StoreSelect } from './shared';
import { useMatAction } from './useMatAction';
import { invalidateMaterials } from './utils';

const PAGE = 20;
const STATUSES = ['RAISED', 'APPROVED', 'PARTIAL', 'ISSUED', 'RECEIVED', 'REJECTED', 'CANCELLED'] as const;

/** /procurement/indents: department sub-stores asking the main store for items, and what was issued. */
export function IndentsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'' | ListMaterialsIndentsStatus>('');
  const [storeId, setStoreId] = useState('');
  const [page, setPage] = useState(1);
  const [newStore, setNewStore] = useState(false);
  const q = useListMaterialsIndents(
    { status: status || undefined, storeId: storeId || undefined, page, pageSize: PAGE },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader
        title={t('materials.indent.title')}
        description={t('materials.indent.text')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Can permission="procurement.item.manage">
              <Button variant="outline" className="min-h-11" onClick={() => setNewStore(true)}>
                {t('materials.store.add')}
              </Button>
            </Can>
            <Can permission="procurement.consume">
              <Button asChild variant="outline" className="min-h-11">
                <Link to="/procurement/consume">{t('materials.consume.title')}</Link>
              </Button>
            </Can>
            <Can permission="procurement.indent.create">
              <Button asChild className="min-h-11">
                <Link to="/procurement/indents/new">
                  <Plus aria-hidden />
                  {t('materials.indent.new')}
                </Link>
              </Button>
            </Can>
          </div>
        }
      />
      <MaterialsTabs />
      <div className="mb-3 flex flex-wrap gap-3">
        <NativeSelect
          className="w-52"
          label={t('materials.common.status')}
          value={status}
          onChange={(v) => {
            setStatus(v as ListMaterialsIndentsStatus | '');
            setPage(1);
          }}
        >
          <option value="">{t('materials.common.allStatuses')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`materials.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
        <div className="w-64">
          <StoreSelect
            label={t('materials.indent.store')}
            value={storeId}
            allowEmpty={t('materials.indent.allStores')}
            departmentOnly
            onChange={(v) => {
              setStoreId(v);
              setPage(1);
            }}
          />
        </div>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('materials.indent.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.indent.no')}</TableHead>
              <TableHead>{t('materials.indent.store')}</TableHead>
              <TableHead>{t('materials.pr.raisedBy')}</TableHead>
              <TableHead className="text-right">{t('materials.indent.lines')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((i) => (
              <TableRow key={i.id}>
                <TableCell>
                  <Link className="font-mono underline underline-offset-2" to={`/procurement/indents/${i.id}`}>
                    {i.indentNo}
                  </Link>
                  {i.urgency === 'URGENT' && <span className="ml-2 text-xs font-semibold text-red-700">{t('materials.pr.urgent')}</span>}
                </TableCell>
                <TableCell>{i.toStore.name}</TableCell>
                <TableCell>
                  {i.raisedBy?.name ?? '—'} · <DateText value={i.createdAt} />
                </TableCell>
                <TableCell className="text-right">{i.lines.length}</TableCell>
                <TableCell>
                  <Status value={i.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      {newStore && <StoreDialog onClose={() => setNewStore(false)} />}
    </div>
  );
}

const storeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9-]{2,20}$/i, 'materials.validation.code'),
  name: z.string().trim().min(2, 'materials.validation.name'),
  departmentId: z.string().min(1, 'validation.required'),
});

/** A department sub-store (OT store, ward store, lab store) that raises indents on the main store. */
function StoreDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const depts = useListDepartments({ active: 'true', pageSize: 100 });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof storeSchema>, unknown, z.output<typeof storeSchema>>({
    resolver: zodResolver(storeSchema),
    defaultValues: { code: '', name: '', departmentId: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const departmentId = useWatch({ control: form.control, name: 'departmentId' });
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await createDepartmentStore({ code: v.code.toUpperCase(), name: v.name, departmentId: v.departmentId });
      toast.success(t('materials.store.added'));
      await invalidateMaterials(queryClient);
      onClose();
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { code: true, name: true, departmentId: true } }));
    }
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('materials.store.add')}</DialogTitle>
          </DialogHeader>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <FormField id="store-dept" label={t('materials.store.department')} error={errors.departmentId}>
            <NativeSelect id="store-dept" value={departmentId} onChange={(v) => form.setValue('departmentId', v, { shouldValidate: true })}>
              <option value="">—</option>
              {depts.data?.items.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="store-code" label={t('materials.common.code')} error={errors.code}>
            <Input id="store-code" className="h-11 font-mono uppercase" {...form.register('code')} />
          </FormField>
          <FormField id="store-name" label={t('materials.common.name')} error={errors.name}>
            <Input id="store-name" className="h-11" {...form.register('name')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={isSubmitting}>
              {isSubmitting ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const linesSchema = z
  .array(
    z.object({
      itemId: z.string(),
      name: z.string(),
      unit: z.string(),
      qty: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'materials.validation.whole'),
    }),
  )
  .min(1, 'materials.validation.oneLine');

const indentSchema = z.object({
  storeId: z.string().min(1, 'materials.validation.store'),
  urgency: z.enum(['ROUTINE', 'URGENT']),
  note: z.string().trim(),
  lines: linesSchema,
});
type IndentValues = z.input<typeof indentSchema>;

/**
 * Shared by "raise indent" and "record consumption": a department store, item lines and a note.
 * `mode` decides the call and the words.
 */
function StoreLinesForm({ mode }: { mode: 'indent' | 'consume' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<IndentValues, unknown, z.output<typeof indentSchema>>({
    resolver: zodResolver(indentSchema),
    defaultValues: { storeId: '', urgency: 'ROUTINE', note: '', lines: [] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const { errors, isSubmitting } = form.formState;
  const storeId = useWatch({ control: form.control, name: 'storeId' });
  const urgency = useWatch({ control: form.control, name: 'urgency' });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const body = { lines: v.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })), ...(v.note ? { note: v.note } : {}) };
    try {
      if (mode === 'indent') {
        const indent = await createMaterialsIndent({ toStoreId: v.storeId, urgency: v.urgency, ...body });
        await invalidateMaterials(queryClient);
        void navigate(`/procurement/indents/${indent.id}`);
      } else {
        await consumeMaterials({ storeId: v.storeId, ...body });
        toast.success(t('materials.consume.saved'));
        await invalidateMaterials(queryClient);
        form.reset({ storeId: v.storeId, urgency: 'ROUTINE', note: '', lines: [] });
      }
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { storeId: true } }));
    }
  });
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-3xl space-y-4">
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="sl-store" label={t('materials.indent.store')} error={errors.storeId}>
          <StoreSelect id="sl-store" departmentOnly value={storeId} onChange={(v) => form.setValue('storeId', v, { shouldValidate: true })} />
        </FormField>
        {mode === 'indent' && (
          <FormField id="sl-urgency" label={t('materials.pr.urgency')}>
            <NativeSelect id="sl-urgency" value={urgency} onChange={(v) => form.setValue('urgency', v as IndentValues['urgency'])}>
              <option value="ROUTINE">{t('materials.pr.routine')}</option>
              <option value="URGENT">{t('materials.pr.urgent')}</option>
            </NativeSelect>
          </FormField>
        )}
      </div>
      <ItemPicker
        onPick={(item) => {
          if (!form.getValues('lines').some((l) => l.itemId === item.id)) lines.append({ itemId: item.id, name: item.name, unit: item.unit, qty: '1' });
        }}
      />
      {errors.lines?.message && (
        <p role="alert" className="text-sm text-destructive">
          {t(errors.lines.message)}
        </p>
      )}
      {lines.fields.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.common.item')}</TableHead>
              <TableHead className="w-32">{t('materials.common.qty')}</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.fields.map((f, k) => (
              <TableRow key={f.id}>
                <TableCell>
                  {f.name} <span className="text-xs text-muted-foreground">{f.unit}</span>
                </TableCell>
                <TableCell>
                  <Input aria-label={t('materials.common.qtyOf', { name: f.name })} aria-invalid={!!errors.lines?.[k]?.qty} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.qty`)} />
                </TableCell>
                <TableCell>
                  <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t('materials.common.removeLine', { name: f.name })} onClick={() => lines.remove(k)}>
                    <Trash2 aria-hidden />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <FormField id="sl-note" label={t('materials.indent.note')}>
        <Input id="sl-note" className="h-11" {...form.register('note')} />
      </FormField>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void navigate(-1)}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="min-h-11" disabled={isSubmitting}>
          {isSubmitting ? t('common.saving') : mode === 'indent' ? t('materials.indent.submit') : t('materials.consume.submit')}
        </Button>
      </div>
    </form>
  );
}

/** /procurement/indents/new */
export function IndentNewPage() {
  const { t } = useTranslation();
  return (
    <div>
      <PageHeader title={t('materials.indent.new')} description={t('materials.indent.newText')} />
      <MaterialsTabs />
      <StoreLinesForm mode="indent" />
    </div>
  );
}

/** /procurement/consume: what a department store used up (FEFO batches are taken by the API). */
export function ConsumePage() {
  const { t } = useTranslation();
  return (
    <div>
      <PageHeader title={t('materials.consume.title')} description={t('materials.consume.text')} />
      <MaterialsTabs />
      <StoreLinesForm mode="consume" />
    </div>
  );
}

/** /procurement/indents/:id: approve (quantities may be cut), issue from the main store, receive at the department. */
export function IndentPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const has = usePermissions();
  const q = useGetMaterialsIndent(id);
  const { busy, run } = useMatAction();
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [receiving, setReceiving] = useState<MaterialsIndentIssuesItem | null>(null);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const ind = q.data;
  const canIssue = (ind.status === 'APPROVED' || ind.status === 'PARTIAL') && ind.lines.some((l) => (l.approvedQty ?? 0) > l.issuedQty);
  return (
    <div>
      <PageHeader
        title={t('materials.indent.titleOne', { no: ind.indentNo })}
        description={`${ind.fromStore.name} → ${ind.toStore.name}`}
        actions={<Status value={ind.status} />}
      />
      <MaterialsTabs />
      <p className="mb-4 text-sm text-muted-foreground">
        {t('materials.pr.raisedBy')}: {ind.raisedBy?.name ?? '—'} · <DateText value={ind.createdAt} withTime />
        {ind.note && ` · ${ind.note}`}
      </p>
      {ind.rejectReason && <p className="mb-4 rounded-md bg-muted p-3 text-sm">{ind.rejectReason}</p>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('materials.common.item')}</TableHead>
            <TableHead className="text-right">{t('materials.indent.asked')}</TableHead>
            <TableHead className="text-right">{t('materials.indent.approvedQty')}</TableHead>
            <TableHead className="text-right">{t('materials.indent.issued')}</TableHead>
            <TableHead className="text-right">{t('materials.po.received')}</TableHead>
            <TableHead className="text-right">{t('materials.indent.backorder')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ind.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>
                {l.item.name} <span className="text-xs text-muted-foreground">{l.item.unit}</span>
              </TableCell>
              <TableCell className="text-right">{l.qty}</TableCell>
              <TableCell className="text-right">{l.approvedQty ?? '—'}</TableCell>
              <TableCell className="text-right">{l.issuedQty}</TableCell>
              <TableCell className="text-right">{l.receivedQty}</TableCell>
              <TableCell className="text-right">{l.backorder || '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="mt-4 flex flex-wrap gap-2">
        {ind.status === 'RAISED' && has('procurement.indent.approve') && (
          <>
            <Button className="min-h-11" disabled={busy} onClick={() => setDialog('approve')}>
              {t('materials.common.approve')}
            </Button>
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('reject')}>
              {t('materials.common.reject')}
            </Button>
          </>
        )}
        {canIssue && has('procurement.issue') && (
          <Button className="min-h-11" disabled={busy} onClick={() => void run(() => issueMaterialsIndent(ind.id, {}), t('materials.indent.issuedToast'))}>
            {t('materials.indent.issue')}
          </Button>
        )}
      </div>
      {ind.issues.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 font-semibold">{t('materials.indent.issues')}</h2>
          <ul className="space-y-3">
            {ind.issues.map((iss) => (
              <li key={iss.id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono">{iss.issueNo}</span>
                  <Status value={iss.status} />
                  <span className="text-muted-foreground">
                    {iss.issuedBy?.name ?? '—'} · <DateText value={iss.issuedAt} withTime />
                  </span>
                  {iss.status === 'IN_TRANSIT' && has('procurement.indent.create') && (
                    <Button size="sm" className="ml-auto min-h-11" onClick={() => setReceiving(iss)}>
                      {t('materials.indent.receive')}
                    </Button>
                  )}
                </div>
                <ul className="mt-2 text-muted-foreground">
                  {iss.lines.map((l) => (
                    <li key={l.id}>
                      {l.item.name} × {l.qty} · {t('materials.grn.batch')} {l.batchNo} · {t('materials.grn.expiry')} <DateText value={l.expiry} />
                      {l.receivedQty !== null && l.receivedQty !== l.qty && ` · ${t('materials.indent.gotOnly', { qty: l.receivedQty })}`}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
      {dialog === 'approve' && <ApproveIndentDialog indent={ind} onClose={() => setDialog(null)} />}
      <ReasonDialog
        open={dialog === 'reject'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('materials.indent.rejectTitle', { no: ind.indentNo })}
        confirmLabel={t('materials.common.reject')}
        pending={busy}
        onConfirm={(reason) => {
          setDialog(null);
          void run(() => approveMaterialsIndent(ind.id, { decision: 'REJECT', reason }), t('materials.indent.rejected'));
        }}
      />
      {receiving && <ReceiveDialog issue={receiving} onClose={() => setReceiving(null)} />}
    </div>
  );
}

const qtyList = z.object({ qty: z.array(z.string().trim().regex(/^\d{1,7}$/, 'materials.validation.whole')) });

/** Approve with the quantity per line (cut it when the store is short or the ask is too much). */
function ApproveIndentDialog({ indent, onClose }: { indent: MaterialsIndent; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useMatAction();
  const form = useForm<z.input<typeof qtyList>, unknown, z.output<typeof qtyList>>({
    resolver: zodResolver(qtyList),
    defaultValues: { qty: indent.lines.map((l) => String(l.qty)) },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () =>
        approveMaterialsIndent(indent.id, {
          decision: 'APPROVE',
          lines: indent.lines.map((l, k) => ({ lineId: l.id, approvedQty: Number(v.qty[k]) })),
        }),
      t('materials.indent.approved'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
          <DialogHeader>
            <DialogTitle>{t('materials.indent.approveTitle', { no: indent.indentNo })}</DialogTitle>
          </DialogHeader>
          {indent.lines.map((l, k) => (
            <div key={l.id} className="grid grid-cols-[1fr_7rem] items-center gap-2">
              <span className="text-sm">
                {l.item.name} ({t('materials.indent.askedN', { qty: l.qty })})
              </span>
              <Input aria-label={t('materials.indent.approvedOf', { name: l.item.name })} aria-invalid={!!errors.qty?.[k]} className="h-11" inputMode="numeric" {...form.register(`qty.${k}`)} />
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('materials.common.approve')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Count what arrived at the department; a short count is recorded against the issue. */
function ReceiveDialog({ issue, onClose }: { issue: MaterialsIndentIssuesItem; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useMatAction();
  const form = useForm<z.input<typeof qtyList>, unknown, z.output<typeof qtyList>>({
    resolver: zodResolver(qtyList),
    defaultValues: { qty: issue.lines.map((l) => String(l.qty)) },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () => receiveMaterialsIssue(issue.id, { lines: issue.lines.map((l, k) => ({ issueLineId: l.id, receivedQty: Number(v.qty[k]) })) }),
      t('materials.indent.receivedToast'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
          <DialogHeader>
            <DialogTitle>{t('materials.indent.receiveTitle', { no: issue.issueNo })}</DialogTitle>
          </DialogHeader>
          {issue.lines.map((l, k) => (
            <div key={l.id} className="grid grid-cols-[1fr_7rem] items-center gap-2">
              <span className="text-sm">
                {l.item.name} ({t('materials.indent.sentN', { qty: l.qty })})
              </span>
              <Input aria-label={t('materials.common.qtyOf', { name: l.item.name })} aria-invalid={!!errors.qty?.[k]} className="h-11" inputMode="numeric" {...form.register(`qty.${k}`)} />
            </div>
          ))}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('materials.indent.receive')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
