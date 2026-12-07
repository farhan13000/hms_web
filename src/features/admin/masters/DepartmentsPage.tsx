import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Building2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  activateDepartment,
  createDepartment,
  deactivateDepartment,
  updateDepartment,
  useListDepartments,
} from '@/api/generated/masters-departments/masters-departments';
import { DepartmentType, type Department, type ListDepartmentsParams } from '@/api/generated/model';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { applyApiError } from '@/lib/form-errors';
import { invalidateMasters } from './cache';
import { CodeAndName, FormField } from './fields';
import { MasterListPage } from './MasterListPage';
import { codeSchema, nameSchema } from './schemas';
import { SheetForm } from './SheetForm';

const TYPES = Object.values(DepartmentType);
const schema = z.object({ code: codeSchema, name: nameSchema, type: z.enum(TYPES) });
type Values = z.input<typeof schema>;

const useDepartments = (params: ListDepartmentsParams) =>
  useListDepartments(params, { query: { placeholderData: keepPreviousData } });

/** Admin > Departments: clinical (OPD, wards), service (lab, radiology) and admin departments. */
export function DepartmentsPage() {
  const { t } = useTranslation();
  const [type, setType] = useState<'all' | DepartmentType>('all');
  const columns = useMemo<ColumnDef<Department>[]>(
    () => [
      {
        id: 'type',
        header: t('masters.departments.type'),
        cell: ({ row }) => (
          <Badge variant="outline">{t(`masters.departments.types.${row.original.type}`)}</Badge>
        ),
      },
    ],
    [t],
  );
  const labels = useMemo(() => ({ type: t('masters.departments.type') }), [t]);

  return (
    <MasterListPage<Department, ListDepartmentsParams>
      kind="departments"
      icon={Building2}
      useList={useDepartments}
      filters={{ type: type === 'all' ? undefined : type }}
      filtering={type !== 'all'}
      columns={columns}
      columnLabels={labels}
      toolbar={
        <Select value={type} onValueChange={(v) => setType(v as typeof type)}>
          <SelectTrigger className="min-h-11 w-44" aria-label={t('masters.departments.type')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('masters.departments.allTypes')}</SelectItem>
            {TYPES.map((v) => (
              <SelectItem key={v} value={v}>
                {t(`masters.departments.types.${v}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      setActive={(id, to) => (to ? activateDepartment(id) : deactivateDepartment(id))}
      renderForm={(p) => <DepartmentForm {...p} />}
    />
  );
}

function DepartmentForm({ item, onDone }: { item?: Department; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { code: item?.code ?? '', name: item?.name ?? '', type: item?.type ?? 'CLINICAL' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (item) await updateDepartment(item.id, values);
      else await createDepartment(values);
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: values.name }));
      await invalidateMasters(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { CODE_EXISTS: ['code', 'masters.errors.codeExists'] },
          fields: { code: true, name: true, type: true },
        }),
      );
    }
  });

  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.departments.add')}
      description={t('masters.departments.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <CodeAndName code={form.register('code')} name={form.register('name')} errors={errors} />
      <FormField id="department-type" label={t('masters.departments.type')} error={errors.type}>
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="department-type" className="min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPES.map((v) => (
                  <SelectItem key={v} value={v}>
                    {t(`masters.departments.types.${v}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
    </SheetForm>
  );
}
