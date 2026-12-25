import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { createRequisition, useListRequisitions } from '@/api/generated/materials/materials';
import type { ListRequisitionsStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { FormSheet, SheetForm } from '@/features/admin/masters/SheetForm';
import { applyApiError } from '@/lib/form-errors';
import { parseRupees } from '@/lib/rupees';
import { ItemPicker, ListShell, MaterialsTabs, NativeSelect, Pager, Status } from './shared';
import { invalidateMaterials } from './utils';

const PAGE = 20;
const STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED', 'CLOSED', 'CANCELLED'] as const;

/** /procurement/requisitions: purchase requisitions; the value decides the approval level and the sourcing route. */
export function RequisitionsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'' | ListRequisitionsStatus>('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const q = useListRequisitions(
    { status: status || undefined, page, pageSize: PAGE },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader
        title={t('materials.pr.title')}
        description={t('materials.pr.text')}
        actions={
          <Can permission="procurement.pr.create">
            <Button className="min-h-11" onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {t('materials.pr.new')}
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
          setStatus(v as ListRequisitionsStatus | '');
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
      <ListShell
        isLoading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        count={q.data?.items.length}
        empty={t('materials.pr.empty')}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.pr.no')}</TableHead>
              <TableHead>{t('materials.common.date')}</TableHead>
              <TableHead>{t('materials.pr.source')}</TableHead>
              <TableHead className="text-right">{t('materials.pr.value')}</TableHead>
              <TableHead>{t('materials.pr.level')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link className="font-mono underline underline-offset-2" to={`/procurement/requisitions/${p.id}`}>
                    {p.prNo}
                  </Link>
                  {p.urgency === 'URGENT' && <span className="ml-2 text-xs font-semibold text-red-700">{t('materials.pr.urgent')}</span>}
                </TableCell>
                <TableCell>
                  <DateText value={p.createdAt} />
                </TableCell>
                <TableCell>{t(`materials.pr.sources.${p.source}`)}</TableCell>
                <TableCell className="text-right">
                  <Money paise={p.estValue} />
                </TableCell>
                <TableCell>{p.required.label}</TableCell>
                <TableCell>
                  <Status value={p.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      <FormSheet open={creating} onOpenChange={setCreating}>
        <PrForm onDone={() => setCreating(false)} />
      </FormSheet>
    </div>
  );
}

const prSchema = z.object({
  urgency: z.enum(['ROUTINE', 'URGENT']),
  justification: z.string().trim().min(3, 'materials.validation.justification'),
  lines: z
    .array(
      z.object({
        itemId: z.string(),
        name: z.string(),
        qty: z.string().trim().regex(/^[1-9]\d{0,6}$/, 'materials.validation.whole'),
        estRate: z
          .string()
          .trim()
          .refine((s) => s === '' || parseRupees(s) !== null, 'materials.validation.amount'),
      }),
    )
    .min(1, 'materials.validation.oneLine'),
});
type PrValues = z.input<typeof prSchema>;

/** Raise a PR: items, quantities and an estimate where there is no contract or past purchase rate. */
function PrForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PrValues, unknown, z.output<typeof prSchema>>({
    resolver: zodResolver(prSchema),
    defaultValues: { urgency: 'ROUTINE', justification: '', lines: [] },
  });
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const { errors, isSubmitting } = form.formState;
  const wUrgency = useWatch({ control: form.control, name: 'urgency' });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const pr = await createRequisition({
        urgency: v.urgency,
        justification: v.justification,
        lines: v.lines.map((l) => ({
          itemId: l.itemId,
          qty: Number(l.qty),
          ...(l.estRate ? { estRate: parseRupees(l.estRate)! } : {}),
        })),
      });
      await invalidateMaterials(queryClient);
      onDone();
      void navigate(`/procurement/requisitions/${pr.id}`);
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { justification: true } }));
    }
  });
  return (
    <SheetForm
      title={t('materials.pr.new')}
      description={t('materials.pr.formText')}
      formError={formError}
      submitting={isSubmitting}
      submitLabel={t('materials.pr.submit')}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <ItemPicker
        onPick={(item) => {
          if (!form.getValues('lines').some((l) => l.itemId === item.id))
            lines.append({ itemId: item.id, name: item.name, qty: '1', estRate: '' });
        }}
      />
      {errors.lines?.message && (
        <p role="alert" className="text-sm text-destructive">
          {t(errors.lines.message)}
        </p>
      )}
      <ul className="space-y-3">
        {lines.fields.map((f, k) => (
          <li key={f.id} className="rounded-md border p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-medium">{f.name}</span>
              <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t('materials.common.removeLine', { name: f.name })} onClick={() => lines.remove(k)}>
                <Trash2 aria-hidden />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FormField id={`pr-qty-${k}`} label={t('materials.common.qty')} error={errors.lines?.[k]?.qty}>
                <Input id={`pr-qty-${k}`} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.qty`)} />
              </FormField>
              <FormField id={`pr-rate-${k}`} label={t('materials.pr.estRate')} error={errors.lines?.[k]?.estRate} hint={t('materials.pr.estHint')}>
                <RupeeInput id={`pr-rate-${k}`} {...form.register(`lines.${k}.estRate`)} />
              </FormField>
            </div>
          </li>
        ))}
      </ul>
      <FormField id="pr-urgency" label={t('materials.pr.urgency')}>
        <NativeSelect id="pr-urgency" value={wUrgency} onChange={(x) => form.setValue('urgency', x as PrValues['urgency'])}>
          <option value="ROUTINE">{t('materials.pr.routine')}</option>
          <option value="URGENT">{t('materials.pr.urgent')}</option>
        </NativeSelect>
      </FormField>
      <FormField id="pr-justification" label={t('materials.pr.justification')} error={errors.justification}>
        <Textarea id="pr-justification" rows={3} {...form.register('justification')} />
      </FormField>
    </SheetForm>
  );
}
