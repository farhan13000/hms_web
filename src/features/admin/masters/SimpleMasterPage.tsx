import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { HandCoins, Tags, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { z } from 'zod';
import {
  activateServiceCategory,
  createServiceCategory,
  deactivateServiceCategory,
  updateServiceCategory,
  useListServiceCategories,
} from '@/api/generated/masters-services/masters-services';
import {
  activatePayerType,
  createPayerType,
  deactivatePayerType,
  updatePayerType,
  useListPayerTypes,
} from '@/api/generated/masters-payer-types/masters-payer-types';
import type { ListPayerTypesParams, ListServiceCategoriesParams } from '@/api/generated/model';
import { applyApiError } from '@/lib/form-errors';
import { invalidateMasters } from './cache';
import { CodeAndName } from './fields';
import { MasterListPage, type MasterRow } from './MasterListPage';
import { simpleMasterSchema } from './schemas';
import { SheetForm } from './SheetForm';

type Api = {
  create: (body: { code: string; name: string }) => Promise<unknown>;
  update: (id: string, body: { code: string; name: string }) => Promise<unknown>;
  activate: (id: string) => Promise<unknown>;
  deactivate: (id: string) => Promise<unknown>;
};

const NO_COLUMNS: never[] = [];
const NO_LABELS = {};

function SimpleMasterPage({
  kind,
  icon,
  useList,
  api,
}: {
  kind: string;
  icon: LucideIcon;
  useList: Parameters<typeof MasterListPage<MasterRow>>[0]['useList'];
  api: Api;
}) {
  return (
    <MasterListPage<MasterRow>
      kind={kind}
      icon={icon}
      useList={useList}
      columns={NO_COLUMNS}
      columnLabels={NO_LABELS}
      setActive={(id, to) => (to ? api.activate(id) : api.deactivate(id))}
      renderForm={(p) => <SimpleForm kind={kind} api={api} {...p} />}
    />
  );
}

function SimpleForm({
  kind,
  api,
  item,
  onDone,
}: {
  kind: string;
  api: Api;
  item?: MasterRow;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof simpleMasterSchema>, unknown, z.output<typeof simpleMasterSchema>>({
    resolver: zodResolver(simpleMasterSchema),
    defaultValues: { code: item?.code ?? '', name: item?.name ?? '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (item) await api.update(item.id, values);
      else await api.create(values);
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: values.name }));
      await invalidateMasters(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { CODE_EXISTS: ['code', 'masters.errors.codeExists'] },
          fields: { code: true, name: true },
        }),
      );
    }
  });

  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t(`masters.${kind}.add`)}
      description={t(`masters.${kind}.formText`)}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <CodeAndName code={form.register('code')} name={form.register('name')} errors={errors} />
    </SheetForm>
  );
}

const useCategories = (params: ListServiceCategoriesParams) =>
  useListServiceCategories(params, { query: { placeholderData: keepPreviousData } });
const categoryApi: Api = {
  create: (b) => createServiceCategory(b),
  update: (id, b) => updateServiceCategory(id, b),
  activate: (id) => activateServiceCategory(id),
  deactivate: (id) => deactivateServiceCategory(id),
};
/** Admin > Service categories: groups of the rate list (lab tests, procedures, room charges, ...). */
export const ServiceCategoriesPage = () => (
  <SimpleMasterPage kind="serviceCategories" icon={Tags} useList={useCategories} api={categoryApi} />
);

const usePayerTypes = (params: ListPayerTypesParams) =>
  useListPayerTypes(params, { query: { placeholderData: keepPreviousData } });
const payerApi: Api = {
  create: (b) => createPayerType(b),
  update: (id, b) => updatePayerType(id, b),
  activate: (id) => activatePayerType(id),
  deactivate: (id) => deactivatePayerType(id),
};
/** Admin > Payer types: who pays the bill (cash, corporate, later insurance / TPA). */
export const PayerTypesPage = () => (
  <SimpleMasterPage kind="payerTypes" icon={HandCoins} useList={usePayerTypes} api={payerApi} />
);
