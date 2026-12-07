import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Stethoscope } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useListDepartmentOptions } from '@/api/generated/masters-departments/masters-departments';
import {
  activateDoctor,
  createDoctor,
  deactivateDoctor,
  updateDoctor,
  useListDoctors,
} from '@/api/generated/masters-doctors/masters-doctors';
import type { Doctor, ListDoctorsParams } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { Money } from '@/components/hms/Money';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Input } from '@/components/ui/input';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { invalidateMasters } from './cache';
import { DoctorLoginPicker } from './DoctorLoginPicker';
import { CodeAndName, FormField, OptionSelect } from './fields';
import { MasterListPage } from './MasterListPage';
import { codeSchema, nameSchema, optionalText, rupeesSchema } from './schemas';
import { SheetForm } from './SheetForm';

const schema = z.object({
  code: codeSchema,
  name: nameSchema,
  qualification: z.string().trim().max(200, 'masters.errors.tooLong'),
  departmentId: z.string().min(1, 'masters.errors.departmentRequired'),
  registrationNo: optionalText(60),
  registrationCouncil: optionalText(120),
  consultationFee: rupeesSchema,
  followUpFee: rupeesSchema,
  followUpDays: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, 'masters.errors.followUpDays')
    .refine((v) => Number(v) <= 365, 'masters.errors.followUpDays'),
  userId: z.string().nullable(),
});
type Values = z.input<typeof schema>;

const useDoctors = (params: ListDoctorsParams) =>
  useListDoctors(params, { query: { placeholderData: keepPreviousData } });

/** Admin > Doctors: who sees patients, in which department, and their OPD fees. */
export function DoctorsPage() {
  const { t } = useTranslation();
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const departments = useListDepartmentOptions({ limit: 50 });
  const columns = useMemo<ColumnDef<Doctor>[]>(
    () => [
      {
        id: 'department',
        header: t('masters.doctors.department'),
        cell: ({ row }) => row.original.department.name,
      },
      {
        id: 'consultationFee',
        header: t('masters.doctors.consultationFee'),
        cell: ({ row }) => <Money paise={row.original.consultationFee} />,
      },
      {
        id: 'followUp',
        header: t('masters.doctors.followUp'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap">
            <Money paise={row.original.followUpFee} />{' '}
            <span className="text-muted-foreground">
              {t('masters.doctors.withinDays', { count: row.original.followUpDays })}
            </span>
          </span>
        ),
      },
    ],
    [t],
  );
  const labels = useMemo(
    () => ({
      department: t('masters.doctors.department'),
      consultationFee: t('masters.doctors.consultationFee'),
      followUp: t('masters.doctors.followUp'),
    }),
    [t],
  );

  return (
    <MasterListPage<Doctor, ListDoctorsParams>
      kind="doctors"
      icon={Stethoscope}
      useList={useDoctors}
      filters={{ departmentId: departmentId ?? undefined }}
      filtering={!!departmentId}
      columns={columns}
      columnLabels={labels}
      toolbar={
        <OptionSelect
          value={departmentId}
          onChange={setDepartmentId}
          options={departments.data}
          noneLabel={t('masters.doctors.allDepartments')}
          ariaLabel={t('masters.doctors.department')}
          className="min-h-11 w-56"
        />
      }
      setActive={(id, to) => (to ? activateDoctor(id) : deactivateDoctor(id))}
      renderForm={(p) => <DoctorForm {...p} />}
    />
  );
}

function DoctorForm({ item, onDone }: { item?: Doctor; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canSeeUsers = usePermission('admin.users.view');
  const departments = useListDepartmentOptions({ limit: 50 });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: item?.code ?? '',
      name: item?.name ?? '',
      qualification: item?.qualification ?? '',
      departmentId: item?.department.id ?? '',
      registrationNo: item?.registrationNo ?? '',
      registrationCouncil: item?.registrationCouncil ?? '',
      consultationFee: item ? paiseToInput(item.consultationFee) : '',
      followUpFee: item ? paiseToInput(item.followUpFee) : '0',
      followUpDays: String(item?.followUpDays ?? 7),
      userId: item?.userId ?? null,
    },
  });
  const { errors, isSubmitting } = form.formState;

  // zodResolver hands over the parsed values (trimmed, upper-cased code, empty text → null)
  const onSubmit = form.handleSubmit(async (v) => {
    const body = {
      code: v.code,
      name: v.name,
      qualification: v.qualification,
      departmentId: v.departmentId,
      registrationNo: v.registrationNo,
      registrationCouncil: v.registrationCouncil,
      consultationFee: parseRupees(v.consultationFee)!, // checked by rupeesSchema
      followUpFee: parseRupees(v.followUpFee)!,
      followUpDays: Number(v.followUpDays),
      // without users.view the picker is hidden: leave the link as it is
      ...(canSeeUsers ? { userId: v.userId } : {}),
    };
    setFormError(null);
    try {
      if (item) await updateDoctor(item.id, body);
      else await createDoctor(body);
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.name }));
      await invalidateMasters(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: {
            CODE_EXISTS: ['code', 'masters.errors.codeExists'],
            UNKNOWN_DEPARTMENT: ['departmentId', 'masters.errors.departmentGone'],
            DEPARTMENT_INACTIVE: ['departmentId', 'masters.errors.departmentInactive'],
            UNKNOWN_USER: ['userId', 'masters.errors.userGone'],
            USER_ALREADY_LINKED: ['userId', 'masters.errors.userAlreadyLinked'],
          },
          fields: {
            code: true,
            name: true,
            qualification: true,
            departmentId: true,
            registrationNo: true,
            registrationCouncil: true,
            consultationFee: 'masters.errors.rupees',
            followUpFee: 'masters.errors.rupees',
            followUpDays: 'masters.errors.followUpDays',
            userId: true,
          },
        }),
      );
    }
  });

  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.doctors.add')}
      description={t('masters.doctors.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <CodeAndName code={form.register('code')} name={form.register('name')} errors={errors} />
      <FormField
        id="doctor-qualification"
        label={t('masters.doctors.qualification')}
        error={errors.qualification}
      >
        <Input
          id="doctor-qualification"
          className="h-11"
          placeholder="MBBS, MD"
          {...form.register('qualification')}
        />
      </FormField>
      <FormField id="doctor-department" label={t('masters.doctors.department')} error={errors.departmentId}>
        <Controller
          control={form.control}
          name="departmentId"
          render={({ field }) => (
            <OptionSelect
              id="doctor-department"
              value={field.value || null}
              onChange={(v) => field.onChange(v ?? '')}
              options={departments.data}
              current={item?.department}
              placeholder={t('masters.doctors.chooseDepartment')}
              invalid={!!errors.departmentId}
            />
          )}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="doctor-fee"
          label={t('masters.doctors.consultationFee')}
          error={errors.consultationFee}
        >
          <RupeeInput
            id="doctor-fee"
            aria-invalid={!!errors.consultationFee}
            {...form.register('consultationFee')}
          />
        </FormField>
        <FormField
          id="doctor-followup-fee"
          label={t('masters.doctors.followUpFee')}
          error={errors.followUpFee}
        >
          <RupeeInput
            id="doctor-followup-fee"
            aria-invalid={!!errors.followUpFee}
            {...form.register('followUpFee')}
          />
        </FormField>
      </div>
      <FormField
        id="doctor-followup-days"
        label={t('masters.doctors.followUpDays')}
        error={errors.followUpDays}
        hint={t('masters.doctors.followUpDaysHint')}
      >
        <Input
          id="doctor-followup-days"
          inputMode="numeric"
          maxLength={3}
          className="h-11 w-28"
          aria-invalid={!!errors.followUpDays}
          {...form.register('followUpDays')}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="doctor-reg-no"
          label={t('masters.doctors.registrationNo')}
          error={errors.registrationNo}
        >
          <Input id="doctor-reg-no" className="h-11" {...form.register('registrationNo')} />
        </FormField>
        <FormField
          id="doctor-reg-council"
          label={t('masters.doctors.registrationCouncil')}
          error={errors.registrationCouncil}
        >
          <Input id="doctor-reg-council" className="h-11" {...form.register('registrationCouncil')} />
        </FormField>
      </div>
      {canSeeUsers && (
        <FormField
          id="doctor-login"
          label={t('masters.doctors.login')}
          error={errors.userId}
          hint={t('masters.doctors.loginHint')}
        >
          <Controller
            control={form.control}
            name="userId"
            render={({ field }) => (
              <DoctorLoginPicker id="doctor-login" value={field.value} onChange={field.onChange} />
            )}
          />
        </FormField>
      )}
    </SheetForm>
  );
}
