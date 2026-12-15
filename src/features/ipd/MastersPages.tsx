import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { BedDouble, DoorClosed, Hospital } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch, type UseFormRegisterReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  createIpdBed,
  createIpdRoom,
  createIpdWard,
  updateIpdBed,
  updateIpdRoom,
  updateIpdWard,
  useListIpdBeds,
  useListIpdRooms,
  useListIpdWards,
} from '@/api/generated/ipd/ipd';
import { useListDepartmentOptions } from '@/api/generated/masters-departments/masters-departments';
import type { IpdBed, IpdRoom, IpdWard } from '@/api/generated/model';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { FormField } from '@/features/admin/masters/fields';
import { MasterListPage, type ListParams } from '@/features/admin/masters/MasterListPage';
import { nameSchema } from '@/features/admin/masters/schemas';
import { SheetForm } from '@/features/admin/masters/SheetForm';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { BED_CATEGORIES, EQUIPMENT, GENDER_RULES, invalidateIpd, WARD_TYPES } from './utils';

const MANAGE = 'ipd.master.manage';
/** The API's rule for ward / room / bed codes: letters, digits and "-", up to 20. */
const ipdCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/, 'ipd.masters.codeFormat');
const optional = (max: number) => z.string().trim().max(max, 'masters.errors.tooLong');

type Row = { id: string; code: string; name: string; isActive: boolean };

/**
 * The IPD master lists come back whole (a hospital has tens of wards, a few hundred beds), so search, the active
 * filter and paging happen here, in the shape MasterListPage expects.
 */
function pageOf<T extends Row>(items: T[], p: ListParams) {
  const q = p.search?.trim().toLowerCase();
  const rows = items.filter(
    (x) =>
      (!q || x.code.toLowerCase().includes(q) || x.name.toLowerCase().includes(q)) &&
      (!p.active || String(x.isActive) === p.active),
  );
  const start = (p.page - 1) * p.pageSize;
  return { items: rows.slice(start, start + p.pageSize), total: rows.length, page: p.page, pageSize: p.pageSize };
}

function Check({ label, field }: { label: string; field: UseFormRegisterReturn }) {
  return (
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className="size-5" {...field} />
      {label}
    </label>
  );
}

function useWardOptions() {
  const wards = useListIpdWards({ includeInactive: 'false' });
  return useMemo(
    () => (wards.data?.items ?? []).map((w): [string, string] => [w.id, `${w.code} · ${w.name}`]),
    [wards.data],
  );
}

/* ------------------------------------------------------------------ wards */

const useWards = (p: ListParams) =>
  useListIpdWards({ includeInactive: 'true' }, { query: { select: (d) => pageOf(d.items, p) } });

/** Admin > Wards: type, gender rule, block / floor, and whether the ward must accept transfers first. */
export function WardsPage() {
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<IpdWard>[]>(
    () => [
      { id: 'type', header: t('ipd.masters.type'), cell: ({ row }) => <Badge variant="outline">{t(`ipd.wardType.${row.original.type}`)}</Badge> },
      { id: 'gender', header: t('ipd.masters.genderRule'), cell: ({ row }) => t(`ipd.gender.${row.original.genderRule}`) },
      { id: 'where', header: t('ipd.masters.where'), cell: ({ row }) => [row.original.block, row.original.floor].filter(Boolean).join(' / ') || '—' },
      { id: 'beds', header: t('ipd.masters.beds'), cell: ({ row }) => row.original.bedCount },
    ],
    [t],
  );
  const labels = useMemo(
    () => ({ type: t('ipd.masters.type'), gender: t('ipd.masters.genderRule'), where: t('ipd.masters.where'), beds: t('ipd.masters.beds') }),
    [t],
  );
  return (
    <MasterListPage<IpdWard>
      kind="wards"
      icon={Hospital}
      useList={useWards}
      columns={columns}
      columnLabels={labels}
      setActive={(id, isActive) => updateIpdWard(id, { isActive })}
      renderForm={(p) => <WardForm {...p} />}
      managePermission={MANAGE}
      invalidate={invalidateIpd}
    />
  );
}

const wardSchema = z.object({
  code: ipdCode,
  name: nameSchema,
  block: optional(40),
  floor: optional(20),
  departmentId: z.string(),
  type: z.enum(WARD_TYPES),
  genderRule: z.enum(GENDER_RULES),
  acceptanceRequired: z.boolean(),
});

function WardForm({ item, onDone }: { item?: IpdWard; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const departments = useListDepartmentOptions({ limit: 50 });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof wardSchema>, unknown, z.output<typeof wardSchema>>({
    resolver: zodResolver(wardSchema),
    defaultValues: {
      code: item?.code ?? '',
      name: item?.name ?? '',
      block: item?.block ?? '',
      floor: item?.floor ?? '',
      departmentId: item?.departmentId ?? '',
      type: item?.type ?? 'GENERAL',
      genderRule: item?.genderRule ?? 'MIXED',
      acceptanceRequired: item?.acceptanceRequired ?? false,
    },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      if (item) {
        await updateIpdWard(item.id, {
          ...v,
          block: v.block || null,
          floor: v.floor || null,
          departmentId: v.departmentId || null,
        });
      } else {
        await createIpdWard({
          code: v.code,
          name: v.name,
          type: v.type,
          genderRule: v.genderRule,
          acceptanceRequired: v.acceptanceRequired,
          ...(v.block ? { block: v.block } : {}),
          ...(v.floor ? { floor: v.floor } : {}),
          ...(v.departmentId ? { departmentId: v.departmentId } : {}),
        });
      }
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.name }));
      await invalidateIpd(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { WARD_CODE_TAKEN: ['code', 'masters.errors.codeExists'] },
          fields: { code: true, name: true, block: true, floor: true, departmentId: true, type: true, genderRule: true },
        }),
      );
    }
  });
  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.wards.add')}
      description={t('masters.wards.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <FormField id="ward-code" label={t('masters.common.code')} error={errors.code}>
          <Input id="ward-code" className="h-11 font-mono uppercase" autoFocus {...form.register('code')} />
        </FormField>
        <FormField id="ward-name" label={t('masters.common.name')} error={errors.name}>
          <Input id="ward-name" className="h-11" {...form.register('name')} />
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="ward-type" label={t('ipd.masters.type')} error={errors.type}>
          <NativeSelect id="ward-type" options={WARD_TYPES.map((x) => [x, t(`ipd.wardType.${x}`)])} {...form.register('type')} />
        </FormField>
        <FormField id="ward-gender" label={t('ipd.masters.genderRule')} error={errors.genderRule}>
          <NativeSelect id="ward-gender" options={GENDER_RULES.map((x) => [x, t(`ipd.gender.${x}`)])} {...form.register('genderRule')} />
        </FormField>
        <FormField id="ward-block" label={t('ipd.masters.block')} error={errors.block}>
          <Input id="ward-block" className="h-11" {...form.register('block')} />
        </FormField>
        <FormField id="ward-floor" label={t('ipd.masters.floor')} error={errors.floor}>
          <Input id="ward-floor" className="h-11" {...form.register('floor')} />
        </FormField>
      </div>
      <FormField id="ward-dept" label={t('ipd.masters.department')} error={errors.departmentId}>
        <NativeSelect
          id="ward-dept"
          emptyLabel={t('ipd.masters.none')}
          options={(departments.data ?? []).map((d) => [d.id, d.name])}
          {...form.register('departmentId')}
        />
      </FormField>
      <Check label={t('ipd.masters.acceptanceRequired')} field={form.register('acceptanceRequired')} />
    </SheetForm>
  );
}

/* ------------------------------------------------------------------ rooms */

type RoomRow = IpdRoom & { name: string };

/** Admin > Rooms: rooms group beds inside a ward (a private room has one bed, a semi-private two). */
export function RoomsPage() {
  const { t } = useTranslation();
  const wardOptions = useWardOptions();
  const [wardId, setWardId] = useState('');
  const wardName = useMemo(() => new Map(wardOptions), [wardOptions]);
  const useRooms = (p: ListParams) =>
    useListIpdRooms(
      { includeInactive: 'true', ...(wardId ? { wardId } : {}) },
      { query: { select: (d) => pageOf(d.items.map((r): RoomRow => ({ ...r, name: r.name ?? r.code })), p) } },
    );
  const columns = useMemo<ColumnDef<RoomRow>[]>(
    () => [{ id: 'ward', header: t('ipd.board.ward'), cell: ({ row }) => wardName.get(row.original.wardId) ?? '—' }],
    [t, wardName],
  );
  return (
    <MasterListPage<RoomRow>
      kind="rooms"
      icon={DoorClosed}
      useList={useRooms}
      filtering={!!wardId}
      columns={columns}
      columnLabels={{ ward: t('ipd.board.ward') }}
      toolbar={
        <NativeSelect
          aria-label={t('ipd.board.ward')}
          className="w-56"
          value={wardId}
          emptyLabel={t('ipd.board.all')}
          onChange={(e) => setWardId(e.target.value)}
          options={wardOptions}
        />
      }
      setActive={(id, isActive) => updateIpdRoom(id, { isActive })}
      renderForm={(p) => <RoomForm {...p} wardOptions={wardOptions} defaultWardId={wardId} />}
      managePermission={MANAGE}
      invalidate={invalidateIpd}
    />
  );
}

const roomSchema = z.object({ wardId: z.string().min(1, 'validation.required'), code: ipdCode, name: optional(80) });

function RoomForm({
  item,
  onDone,
  wardOptions,
  defaultWardId,
}: {
  item?: RoomRow;
  onDone: () => void;
  wardOptions: [string, string][];
  defaultWardId: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof roomSchema>, unknown, z.output<typeof roomSchema>>({
    resolver: zodResolver(roomSchema),
    defaultValues: { wardId: item?.wardId ?? defaultWardId, code: item?.code ?? '', name: item?.name === item?.code ? '' : (item?.name ?? '') },
  });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      if (item) await updateIpdRoom(item.id, { code: v.code, name: v.name || null });
      else await createIpdRoom({ wardId: v.wardId, code: v.code, ...(v.name ? { name: v.name } : {}) });
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.name || v.code }));
      await invalidateIpd(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { ROOM_CODE_TAKEN: ['code', 'masters.errors.codeExists'] },
          fields: { wardId: true, code: true, name: true },
        }),
      );
    }
  });
  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.rooms.add')}
      description={t('masters.rooms.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <FormField id="room-ward" label={t('ipd.board.ward')} error={errors.wardId}>
        <NativeSelect
          id="room-ward"
          disabled={!!item}
          emptyLabel={t('ipd.masters.pick')}
          options={wardOptions}
          {...form.register('wardId')}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <FormField id="room-code" label={t('masters.common.code')} error={errors.code}>
          <Input id="room-code" className="h-11 font-mono uppercase" autoFocus {...form.register('code')} />
        </FormField>
        <FormField id="room-name" label={t('ipd.masters.roomName')} error={errors.name}>
          <Input id="room-name" className="h-11" {...form.register('name')} />
        </FormField>
      </div>
    </SheetForm>
  );
}

/* ------------------------------------------------------------------- beds */

type BedRow = IpdBed & { name: string };

/** Admin > Beds: code, category (sets the bed rent class), equipment for the suggestion engine, surge beds. */
export function BedsPage() {
  const { t } = useTranslation();
  const wardOptions = useWardOptions();
  const [wardId, setWardId] = useState('');
  const wardName = useMemo(() => new Map(wardOptions), [wardOptions]);
  const useBeds = (p: ListParams) =>
    useListIpdBeds(
      { includeInactive: 'true', ...(wardId ? { wardId } : {}) },
      { query: { select: (d) => pageOf(d.items.map((b): BedRow => ({ ...b, name: b.code })), p) } },
    );
  const columns = useMemo<ColumnDef<BedRow>[]>(
    () => [
      { id: 'ward', header: t('ipd.board.ward'), cell: ({ row }) => wardName.get(row.original.wardId) ?? '—' },
      { id: 'category', header: t('ipd.board.category'), cell: ({ row }) => t(`ipd.category.${row.original.category}`) },
      { id: 'tariff', header: t('ipd.masters.tariffClass'), cell: ({ row }) => row.original.tariffClass },
      {
        id: 'equipment',
        header: t('ipd.masters.equipment'),
        cell: ({ row }) =>
          [...row.original.equipment.map((e) => t(`ipd.need.${e}`)), ...(row.original.isVirtual ? [t('ipd.masters.virtual')] : [])].join(', ') || '—',
      },
      { id: 'status', header: t('ipd.board.status'), cell: ({ row }) => t(`ipd.status.${row.original.status}`) },
    ],
    [t, wardName],
  );
  const labels = {
    ward: t('ipd.board.ward'),
    category: t('ipd.board.category'),
    tariff: t('ipd.masters.tariffClass'),
    equipment: t('ipd.masters.equipment'),
    status: t('ipd.board.status'),
  };
  return (
    <MasterListPage<BedRow>
      kind="beds"
      icon={BedDouble}
      useList={useBeds}
      filtering={!!wardId}
      showCode={false}
      columns={columns}
      columnLabels={labels}
      toolbar={
        <NativeSelect
          aria-label={t('ipd.board.ward')}
          className="w-56"
          value={wardId}
          emptyLabel={t('ipd.board.all')}
          onChange={(e) => setWardId(e.target.value)}
          options={wardOptions}
        />
      }
      setActive={(id, isActive) => updateIpdBed(id, { isActive })}
      renderForm={(p) => <BedForm {...p} wardOptions={wardOptions} defaultWardId={wardId} />}
      managePermission={MANAGE}
      invalidate={invalidateIpd}
    />
  );
}

const bedSchema = z.object({
  wardId: z.string().min(1, 'validation.required'),
  roomId: z.string(),
  code: ipdCode,
  category: z.enum(BED_CATEGORIES),
  tariffClass: z.string().trim().min(1, 'validation.required').max(40, 'masters.errors.tooLong'),
  equipment: z.array(z.enum(EQUIPMENT)),
  isolationCapable: z.boolean(),
  isVirtual: z.boolean(),
});

function BedForm({
  item,
  onDone,
  wardOptions,
  defaultWardId,
}: {
  item?: BedRow;
  onDone: () => void;
  wardOptions: [string, string][];
  defaultWardId: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<z.input<typeof bedSchema>, unknown, z.output<typeof bedSchema>>({
    resolver: zodResolver(bedSchema),
    defaultValues: {
      wardId: item?.wardId ?? defaultWardId,
      roomId: item?.roomId ?? '',
      code: item?.code ?? '',
      category: (item?.category as (typeof BED_CATEGORIES)[number] | undefined) ?? 'GENERAL',
      tariffClass: item?.tariffClass ?? 'GENERAL',
      equipment: (item?.equipment ?? []) as (typeof EQUIPMENT)[number][],
      isolationCapable: item?.isolationCapable ?? false,
      isVirtual: item?.isVirtual ?? false,
    },
  });
  const wardId = useWatch({ control: form.control, name: 'wardId' });
  const rooms = useListIpdRooms({ wardId }, { query: { enabled: !!wardId } });
  const { errors, isSubmitting } = form.formState;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const common = {
      code: v.code,
      category: v.category,
      tariffClass: v.tariffClass,
      equipment: v.equipment,
      isolationCapable: v.isolationCapable,
      isVirtual: v.isVirtual,
    };
    try {
      if (item) await updateIpdBed(item.id, { ...common, roomId: v.roomId || null });
      else await createIpdBed({ ...common, wardId: v.wardId, ...(v.roomId ? { roomId: v.roomId } : {}) });
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.code }));
      await invalidateIpd(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { BED_CODE_TAKEN: ['code', 'masters.errors.codeExists'] },
          fields: { wardId: true, roomId: true, code: true, category: true, tariffClass: true },
        }),
      );
    }
  });
  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.code }) : t('masters.beds.add')}
      description={t('masters.beds.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="bed-ward" label={t('ipd.board.ward')} error={errors.wardId}>
          <NativeSelect
            id="bed-ward"
            disabled={!!item}
            emptyLabel={t('ipd.masters.pick')}
            options={wardOptions}
            {...form.register('wardId', { onChange: () => form.setValue('roomId', '') })}
          />
        </FormField>
        <FormField id="bed-room" label={t('ipd.masters.room')} error={errors.roomId}>
          <NativeSelect
            id="bed-room"
            emptyLabel={t('ipd.masters.none')}
            options={(rooms.data?.items ?? []).map((r) => [r.id, r.name ? `${r.code} · ${r.name}` : r.code])}
            {...form.register('roomId')}
          />
        </FormField>
        <FormField id="bed-code" label={t('masters.common.code')} error={errors.code}>
          <Input id="bed-code" className="h-11 font-mono uppercase" autoFocus {...form.register('code')} />
        </FormField>
        <FormField id="bed-category" label={t('ipd.board.category')} error={errors.category}>
          <NativeSelect
            id="bed-category"
            options={BED_CATEGORIES.map((c) => [c, t(`ipd.category.${c}`)])}
            {...form.register('category')}
          />
        </FormField>
        <FormField
          id="bed-tariff"
          label={t('ipd.masters.tariffClass')}
          error={errors.tariffClass}
          hint={t('ipd.masters.tariffHint')}
        >
          <Input id="bed-tariff" className="h-11" {...form.register('tariffClass')} />
        </FormField>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t('ipd.masters.equipment')}</legend>
        <div className="grid grid-cols-2 gap-x-4">
          {EQUIPMENT.map((e) => (
            <label key={e} className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5" value={e} {...form.register('equipment')} />
              {t(`ipd.need.${e}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Check label={t('ipd.masters.isolation')} field={form.register('isolationCapable')} />
      <Check label={t('ipd.masters.virtualHint')} field={form.register('isVirtual')} />
    </SheetForm>
  );
}
