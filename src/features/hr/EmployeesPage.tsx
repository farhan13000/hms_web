import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { createHrEmployee, useListHrEmployees } from '@/api/generated/hr/hr';
import type { HrEmployeeSummary, ListHrEmployeesCategory, ListHrEmployeesStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { FormSheet, SheetForm } from '@/features/admin/masters/SheetForm';
import { applyApiError } from '@/lib/form-errors';
import { DeptSelect, HrTabs, ListShell, NativeSelect, Pager, Status } from './shared';
import { CATEGORIES, EMPLOYEE_STATUSES, invalidateHr, isoDay, splitList } from './utils';

const PAGE = 20;

/** /hr/employees: the staff directory. */
export function EmployeesPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const q = useListHrEmployees(
    {
      search: search.trim() || undefined,
      status: (status || undefined) as ListHrEmployeesStatus | undefined,
      category: (category || undefined) as ListHrEmployeesCategory | undefined,
      departmentId: departmentId || undefined,
      page,
      pageSize: PAGE,
    },
    { query: { placeholderData: keepPreviousData } },
  );
  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };
  return (
    <div>
      <PageHeader
        title={t('hr.employees.title')}
        description={t('hr.employees.text')}
        actions={
          <Can permission="hr.employee.manage">
            <Button className="min-h-11" onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              {t('hr.employees.new')}
            </Button>
          </Can>
        }
      />
      <HrTabs />
      <div className="mb-3 grid gap-2 sm:grid-cols-4">
        <Input
          className="h-11"
          autoFocus
          aria-label={t('hr.employees.search')}
          placeholder={t('hr.employees.search')}
          value={search}
          onChange={(e) => reset(setSearch)(e.target.value)}
        />
        <NativeSelect label={t('hr.common.status')} value={status} onChange={reset(setStatus)}>
          <option value="">{t('hr.common.allStatuses')}</option>
          {EMPLOYEE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`hr.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect label={t('hr.common.category')} value={category} onChange={reset(setCategory)}>
          <option value="">{t('hr.common.allCategories')}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`hr.category.${c}`)}
            </option>
          ))}
        </NativeSelect>
        <DeptSelect value={departmentId} onChange={reset(setDepartmentId)} allowEmpty={t('hr.common.allDepartments')} />
      </div>
      <ListShell
        isLoading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        count={q.data?.items.length}
        empty={t('hr.employees.empty')}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.employees.empNo')}</TableHead>
              <TableHead>{t('hr.employees.name')}</TableHead>
              <TableHead>{t('hr.employees.designation')}</TableHead>
              <TableHead>{t('hr.common.department')}</TableHead>
              <TableHead>{t('hr.employees.joined')}</TableHead>
              <TableHead>{t('hr.common.status')}</TableHead>
              <TableHead>{t('hr.employees.signIn')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="font-mono text-xs">{e.empNo}</TableCell>
                <TableCell>
                  <Link className="font-medium underline-offset-4 hover:underline" to={`/hr/employees/${e.id}`}>
                    {e.name}
                  </Link>
                  <div className="text-xs text-muted-foreground">{t(`hr.category.${e.category}`)}</div>
                </TableCell>
                <TableCell>
                  {e.designation}
                  {e.grade ? ` · ${e.grade}` : ''}
                </TableCell>
                <TableCell>{e.department?.name ?? '—'}</TableCell>
                <TableCell>
                  <DateText value={e.joinDate} />
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    <Status value={e.status} />
                    <Standing employee={e} />
                  </div>
                </TableCell>
                <TableCell>{e.hasLogin ? t('hr.common.yes') : t('hr.common.no')}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      <FormSheet open={creating} onOpenChange={setCreating}>
        <NewEmployeeForm onDone={() => setCreating(false)} />
      </FormSheet>
    </div>
  );
}

/** Red pill when a clinical person may not work today (no / lapsed registration). */
export function Standing({ employee }: { employee: Pick<HrEmployeeSummary, 'standing' | 'category'> }) {
  const { t } = useTranslation();
  if (employee.standing.ok || !employee.standing.reason) return null;
  return (
    <span title={employee.standing.detail ?? undefined}>
      <StatusBadge tone="danger">{t(`hr.standing.${employee.standing.reason}`)}</StatusBadge>
    </span>
  );
}

const optional = (schema: z.ZodString) => schema.or(z.literal(''));
const schema = z.object({
  name: z.string().trim().min(2, 'hr.validation.name').max(100),
  category: z.enum(CATEGORIES),
  designation: z.string().trim().min(2, 'hr.validation.designation').max(100),
  grade: z.string().trim().max(20),
  departmentId: z.string(),
  joinDate: z.string().min(10, 'hr.validation.date'),
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'hr.validation.mobile'),
  email: z.email('hr.validation.email').or(z.literal('')),
  dob: z.string(),
  gender: z.enum(['', 'M', 'F', 'O']),
  pan: optional(z.string().regex(/^[A-Za-z]{5}\d{4}[A-Za-z]$/, 'hr.validation.pan')),
  aadhaarLast4: optional(z.string().regex(/^\d{4}$/, 'hr.validation.aadhaar')),
  uan: optional(z.string().regex(/^\d{12}$/, 'hr.validation.uan')),
  bankName: z.string().trim().max(100),
  bankAccount: optional(z.string().regex(/^\d{6,18}$/, 'hr.validation.bankAccount')),
  bankIfsc: optional(z.string().regex(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, 'hr.validation.ifsc')),
  roles: z.string(),
});
type Values = z.infer<typeof schema>;
const nul = (v: string) => (v.trim() ? v.trim() : null);

function NewEmployeeForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      category: 'NURSE',
      designation: '',
      grade: '',
      departmentId: '',
      joinDate: isoDay(new Date()),
      mobile: '',
      email: '',
      dob: '',
      gender: '',
      pan: '',
      aadhaarLast4: '',
      uan: '',
      bankName: '',
      bankAccount: '',
      bankIfsc: '',
      roles: '',
    },
  });
  const { register, formState, handleSubmit, setValue, control } = form;
  const [category, departmentId, gender] = useWatch({ control, name: ['category', 'departmentId', 'gender'] });
  const e = formState.errors;
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const created = await createHrEmployee({
        name: v.name.trim(),
        category: v.category,
        designation: v.designation.trim(),
        grade: nul(v.grade),
        departmentId: v.departmentId || null,
        joinDate: v.joinDate,
        mobile: v.mobile,
        email: nul(v.email),
        dob: v.dob || null,
        gender: v.gender || null,
        pan: nul(v.pan)?.toUpperCase() ?? null,
        aadhaarLast4: nul(v.aadhaarLast4),
        uan: nul(v.uan),
        bankName: nul(v.bankName),
        bankAccount: nul(v.bankAccount),
        bankIfsc: nul(v.bankIfsc)?.toUpperCase() ?? null,
        roles: splitList(v.roles),
      });
      await invalidateHr(queryClient);
      onDone();
      void navigate(`/hr/employees/${created.id}`);
    } catch (err) {
      setFormError(
        applyApiError(form, err, {
          fields: { name: true, mobile: true, pan: true, bankIfsc: true, bankAccount: true, uan: true, joinDate: true, designation: true },
        }),
      );
    }
  });
  return (
    <SheetForm
      title={t('hr.employees.new')}
      description={t('hr.employees.newText')}
      formError={formError}
      submitting={formState.isSubmitting}
      onSubmit={(ev) => void onSubmit(ev)}
      onCancel={onDone}
    >
      <FormField id="emp-name" label={t('hr.employees.name')} error={e.name}>
        <Input id="emp-name" className="h-11" autoFocus {...register('name')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="emp-category" label={t('hr.common.category')} error={e.category}>
          <NativeSelect id="emp-category" value={category} onChange={(v) => setValue('category', v as Values['category'])}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`hr.category.${c}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="emp-dept" label={t('hr.common.department')}>
          <DeptSelect id="emp-dept" value={departmentId} onChange={(v) => setValue('departmentId', v)} allowEmpty={t('hr.common.none')} />
        </FormField>
        <FormField id="emp-designation" label={t('hr.employees.designation')} error={e.designation}>
          <Input id="emp-designation" className="h-11" {...register('designation')} />
        </FormField>
        <FormField id="emp-grade" label={t('hr.employees.grade')} error={e.grade} hint={t('hr.employees.gradeHint')}>
          <Input id="emp-grade" className="h-11" {...register('grade')} />
        </FormField>
        <FormField id="emp-join" label={t('hr.employees.joinDate')} error={e.joinDate}>
          <Input id="emp-join" type="date" className="h-11" {...register('joinDate')} />
        </FormField>
        <FormField id="emp-mobile" label={t('hr.employees.mobile')} error={e.mobile}>
          <Input id="emp-mobile" inputMode="numeric" maxLength={10} className="h-11" {...register('mobile')} />
        </FormField>
        <FormField id="emp-email" label={t('hr.employees.email')} error={e.email}>
          <Input id="emp-email" type="email" className="h-11" {...register('email')} />
        </FormField>
        <FormField id="emp-dob" label={t('hr.employees.dob')}>
          <Input id="emp-dob" type="date" className="h-11" {...register('dob')} />
        </FormField>
        <FormField id="emp-gender" label={t('hr.employees.gender')}>
          <NativeSelect id="emp-gender" value={gender} onChange={(v) => setValue('gender', v as Values['gender'])}>
            <option value="">—</option>
            <option value="F">{t('hr.gender.F')}</option>
            <option value="M">{t('hr.gender.M')}</option>
            <option value="O">{t('hr.gender.O')}</option>
          </NativeSelect>
        </FormField>
      </div>
      <h3 className="pt-2 font-medium">{t('hr.employees.statutory')}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="emp-pan" label={t('hr.employees.pan')} error={e.pan}>
          <Input id="emp-pan" className="h-11 uppercase" maxLength={10} {...register('pan')} />
        </FormField>
        <FormField id="emp-aadhaar" label={t('hr.employees.aadhaarLast4')} error={e.aadhaarLast4} hint={t('hr.employees.aadhaarHint')}>
          <Input id="emp-aadhaar" inputMode="numeric" maxLength={4} className="h-11" {...register('aadhaarLast4')} />
        </FormField>
        <FormField id="emp-uan" label={t('hr.employees.uan')} error={e.uan}>
          <Input id="emp-uan" inputMode="numeric" maxLength={12} className="h-11" {...register('uan')} />
        </FormField>
        <FormField id="emp-bank" label={t('hr.employees.bankName')}>
          <Input id="emp-bank" className="h-11" {...register('bankName')} />
        </FormField>
        <FormField id="emp-account" label={t('hr.employees.bankAccount')} error={e.bankAccount}>
          <Input id="emp-account" inputMode="numeric" className="h-11" {...register('bankAccount')} />
        </FormField>
        <FormField id="emp-ifsc" label={t('hr.employees.bankIfsc')} error={e.bankIfsc}>
          <Input id="emp-ifsc" className="h-11 uppercase" maxLength={11} {...register('bankIfsc')} />
        </FormField>
      </div>
      <FormField id="emp-roles" label={t('hr.employees.roles')} hint={t('hr.employees.rolesHint')}>
        <Textarea id="emp-roles" rows={2} {...register('roles')} />
      </FormField>
    </SheetForm>
  );
}
