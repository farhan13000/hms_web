import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { createRfq, useGetRequisition, useListRfqs, useListVendors } from '@/api/generated/materials/materials';
import type { ListRfqsStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError, errorText } from '@/lib/form-errors';
import { ItemPicker, ListShell, MaterialsTabs, NativeSelect, Pager, Status } from './shared';
import { invalidateMaterials } from './utils';

const PAGE = 20;
const STATUSES = ['OPEN', 'OPENED', 'AWARDED', 'CANCELLED'] as const;

/** /procurement/rfqs: requests for quotation. Quotes stay sealed until the closing time. */
export function RfqsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'' | ListRfqsStatus>('');
  const [page, setPage] = useState(1);
  const q = useListRfqs({ status: status || undefined, page, pageSize: PAGE }, { query: { placeholderData: keepPreviousData } });
  return (
    <div>
      <PageHeader
        title={t('materials.rfq.title')}
        description={t('materials.rfq.text')}
        actions={
          <Can permission="procurement.rfq.manage">
            <Button asChild className="min-h-11">
              <Link to="/procurement/rfqs/new">
                <Plus aria-hidden />
                {t('materials.rfq.new')}
              </Link>
            </Button>
          </Can>
        }
      />
      <MaterialsTabs />
      <NativeSelect
        className="mb-3 w-52"
        label={t('materials.common.status')}
        value={status}
        onChange={(v) => {
          setStatus(v as ListRfqsStatus | '');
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
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('materials.rfq.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.rfq.no')}</TableHead>
              <TableHead>{t('materials.rfq.subject')}</TableHead>
              <TableHead>{t('materials.rfq.closes')}</TableHead>
              <TableHead className="text-right">{t('materials.rfq.quotes')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link className="font-mono underline underline-offset-2" to={`/procurement/rfqs/${r.id}`}>
                    {r.rfqNo}
                  </Link>
                </TableCell>
                <TableCell>{r.title}</TableCell>
                <TableCell>
                  <DateText value={r.closesAt} withTime />
                </TableCell>
                <TableCell className="text-right">
                  {r.quotesReceived} / {r.vendors.length}
                </TableCell>
                <TableCell>
                  <Status value={r.status} />
                  {r.sealed && <span className="ml-2 text-xs text-muted-foreground">{t('materials.rfq.sealed')}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
    </div>
  );
}

const rfqSchema = z.object({
  title: z.string().trim().min(3, 'materials.validation.subject'),
  closesAt: z
    .string()
    .min(1, 'validation.required')
    .refine((s) => new Date(s).getTime() > Date.now(), 'materials.validation.future'),
  vendorIds: z.array(z.string()).min(1, 'materials.validation.vendors'),
  lines: z
    .array(
      z.object({
        itemId: z.string(),
        name: z.string(),
        prLineId: z.string(),
        qty: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'materials.validation.whole'),
        spec: z.string().trim(),
      }),
    )
    .min(1, 'materials.validation.oneLine'),
});
type RfqValues = z.input<typeof rfqSchema>;

/** Tomorrow 11:00 in the local clock, as a datetime-local value. */
function defaultClose(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T11:00`;
}

/** /procurement/rfqs/new[?prId=]: invite vendors to quote. From an approved PR its open lines come in. */
export function RfqNewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const prId = params.get('prId') ?? '';
  const pr = useGetRequisition(prId, { query: { enabled: !!prId } });
  const vendors = useListVendors({ status: 'ACTIVE', pageSize: 100 });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<RfqValues, unknown, z.output<typeof rfqSchema>>({
    resolver: zodResolver(rfqSchema),
    defaultValues: { title: '', closesAt: defaultClose(), vendorIds: [], lines: [] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const filled = useRef(false);
  useEffect(() => {
    if (filled.current || !pr.data) return;
    filled.current = true;
    form.setValue('title', pr.data.prNo);
    form.setValue(
      'lines',
      pr.data.lines
        .filter((l) => l.orderedQty < l.qty)
        .map((l) => ({ itemId: l.item.id, name: l.item.name, prLineId: l.id, qty: String(l.qty - l.orderedQty), spec: '' })),
    );
  }, [pr.data, form]);
  const { errors, isSubmitting } = form.formState;
  const chosen = useWatch({ control: form.control, name: 'vendorIds' });
  const toggle = (id: string) =>
    form.setValue('vendorIds', chosen.includes(id) ? chosen.filter((v) => v !== id) : [...chosen, id], { shouldValidate: true });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const rfq = await createRfq({
        title: v.title,
        closesAt: new Date(v.closesAt).toISOString(),
        vendorIds: v.vendorIds,
        lines: v.lines.map((l) => ({
          itemId: l.itemId,
          qty: Number(l.qty),
          ...(l.spec ? { spec: l.spec } : {}),
          ...(l.prLineId ? { prLineId: l.prLineId } : {}),
        })),
      });
      await invalidateMaterials(queryClient);
      void navigate(`/procurement/rfqs/${rfq.id}`);
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { title: true, closesAt: true } }));
    }
  });
  return (
    <div>
      <PageHeader title={t('materials.rfq.new')} description={t('materials.rfq.newText')} />
      <MaterialsTabs />
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-4xl space-y-4">
        {formError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
          <FormField id="rfq-title" label={t('materials.rfq.subject')} error={errors.title}>
            <Input id="rfq-title" className="h-11" autoFocus {...form.register('title')} />
          </FormField>
          <FormField id="rfq-closes" label={t('materials.rfq.closes')} error={errors.closesAt} hint={t('materials.rfq.closesHint')}>
            <Input id="rfq-closes" type="datetime-local" className="h-11" {...form.register('closesAt')} />
          </FormField>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('materials.rfq.invite')}</legend>
          {vendors.isLoading && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
          <div className="grid gap-1 sm:grid-cols-2">
            {vendors.data?.items.map((v) => (
              <label key={v.id} className="flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm">
                <input type="checkbox" className="size-4" checked={chosen.includes(v.id)} onChange={() => toggle(v.id)} />
                {v.name}
                {v.compliance.length > 0 && <span className="text-xs text-amber-700">({t('materials.vendors.notCompliant')})</span>}
              </label>
            ))}
          </div>
          {errors.vendorIds && (
            <p role="alert" className="mt-1 text-sm text-destructive">
              {errorText(errors.vendorIds.message)}
            </p>
          )}
        </fieldset>
        {!prId && (
          <ItemPicker
            onPick={(item) => {
              if (!form.getValues('lines').some((l) => l.itemId === item.id))
                lines.append({ itemId: item.id, name: item.name, prLineId: '', qty: '1', spec: item.spec ?? '' });
            }}
          />
        )}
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
                <TableHead>{t('materials.rfq.spec')}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.fields.map((f, k) => (
                <TableRow key={f.id}>
                  <TableCell>{f.name}</TableCell>
                  <TableCell>
                    <Input aria-label={t('materials.common.qtyOf', { name: f.name })} aria-invalid={!!errors.lines?.[k]?.qty} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.qty`)} />
                  </TableCell>
                  <TableCell>
                    <Input aria-label={t('materials.rfq.specOf', { name: f.name })} className="h-11" {...form.register(`lines.${k}.spec`)} />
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
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void navigate(-1)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" className="min-h-11" disabled={isSubmitting}>
            {isSubmitting ? t('common.saving') : t('materials.rfq.send')}
          </Button>
        </div>
      </form>
    </div>
  );
}
