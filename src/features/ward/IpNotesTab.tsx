import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useAddEmrIpNoteAddendum,
  useCreateEmrIpNote,
  useListEmrIpNotes,
  useSignEmrIpNote,
  useUpdateEmrIpNote,
} from '@/api/generated/emr-inpatient/emr-inpatient';
import { useListDepartmentOptions } from '@/api/generated/masters-departments/masters-departments';
import { useListDoctorOptions } from '@/api/generated/masters-doctors/masters-doctors';
import type { EmrIpNote } from '@/api/generated/model';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { AddendumFormDialog } from '@/features/emr/AddendumDialog';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { invalidateInpatient, wardErrorText } from './utils';

const TYPES = ['PROGRESS', 'CONSULTANT_VISIT', 'REFERRAL'] as const;
const SOAP = ['subjective', 'objective', 'assessment', 'plan'] as const;
const schema = z
  .object({
    type: z.enum(TYPES),
    subjective: z.string().trim().max(5000),
    objective: z.string().trim().max(5000),
    assessment: z.string().trim().max(5000),
    plan: z.string().trim().max(5000),
    referToDepartmentId: z.string(),
    referToDoctorId: z.string(),
  })
  .refine((v) => v.type !== 'REFERRAL' || !!v.referToDepartmentId || !!v.referToDoctorId, {
    path: ['referToDepartmentId'],
    message: 'ward.ipNotes.referTarget',
  });
type Values = z.infer<typeof schema>;
const empty: Values = {
  type: 'PROGRESS',
  subjective: '',
  objective: '',
  assessment: '',
  plan: '',
  referToDepartmentId: '',
  referToDoctorId: '',
};
const fromNote = (n: EmrIpNote): Values => ({
  type: n.type,
  subjective: n.subjective,
  objective: n.objective,
  assessment: n.assessment,
  plan: n.plan,
  referToDepartmentId: n.referToDepartment?.id ?? '',
  referToDoctorId: n.referToDoctor?.id ?? '',
});

/**
 * The doctor's inpatient notes (M04): daily progress (SOAP), consultant visits and referrals. A note is a draft
 * until signed (Ctrl+S saves, Ctrl+Enter signs); a signed note is locked and corrected with an addendum.
 */
export function IpNotesTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const me = useAuthStore((s) => s.user?.id);
  const notes = useListEmrIpNotes(admissionId);
  const [editing, setEditing] = useState<EmrIpNote | 'new' | null>(null);
  const [addendumFor, setAddendumFor] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const addAddendum = useAddEmrIpNoteAddendum();
  const canWrite = live && has('emr.write');

  return (
    <div className="space-y-4">
      {canWrite && editing === null && (
        <Button className="min-h-11" onClick={() => setEditing('new')}>
          {t('ward.ipNotes.new')}
        </Button>
      )}
      {editing !== null && (
        <NoteEditor
          key={editing === 'new' ? 'new' : editing.id}
          admissionId={admissionId}
          note={editing === 'new' ? null : editing}
          canSign={has('emr.sign')}
          onDone={() => setEditing(null)}
        />
      )}
      {notes.isPending ? (
        <Skeleton className="h-40" />
      ) : notes.isError ? (
        <ErrorState error={notes.error} onRetry={() => void notes.refetch()} />
      ) : notes.data.items.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">{t('ward.ipNotes.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {notes.data.items.map((n) => (
            <li key={n.id} className="space-y-2 rounded-lg border bg-background p-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="info">{t(`ward.ipNotes.type.${n.type}`)}</StatusBadge>
                <StatusBadge tone={n.status === 'SIGNED' ? 'success' : 'warning'}>
                  {t(`ward.ipNotes.status.${n.status}`)}
                </StatusBadge>
                <span className="text-sm text-muted-foreground">
                  {formatDateTime(n.eventAt)} · {n.author.name}
                  {n.doctor && n.type === 'CONSULTANT_VISIT' && ` · ${n.doctor.name}`}
                  {n.lateEntry && ` · ${t('ward.notes.late')}`}
                </span>
                <span className="ml-auto flex gap-2">
                  {canWrite && n.status === 'DRAFT' && n.author.id === me && editing === null && (
                    <Button variant="outline" className="min-h-11" onClick={() => setEditing(n)}>
                      {t('common.edit')}
                    </Button>
                  )}
                  {canWrite && n.status === 'SIGNED' && (
                    <Button variant="outline" className="min-h-11" onClick={() => setAddendumFor(n.id)}>
                      {t('ward.ipNotes.addendum')}
                    </Button>
                  )}
                </span>
              </div>
              {(n.referToDepartment || n.referToDoctor) && (
                <p className="text-sm font-medium">
                  {t('ward.ipNotes.referredTo', {
                    to: [n.referToDepartment?.name, n.referToDoctor?.name].filter(Boolean).join(' · '),
                  })}
                </p>
              )}
              <dl className="grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                {SOAP.filter((k) => n[k]).map((k) => (
                  <div key={k} className="contents">
                    <dt className="font-semibold">{t(`ward.ipNotes.soap.${k}`)}</dt>
                    <dd className="whitespace-pre-wrap">{n[k]}</dd>
                  </div>
                ))}
              </dl>
              {n.addenda.map((x) => (
                <div key={x.id} className="rounded-md border-l-4 border-l-amber-500 bg-amber-50 p-2 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {t('ward.ipNotes.addendumBy', { name: x.author.name, time: formatDateTime(x.at) })} ·{' '}
                    {x.reason}
                  </p>
                  <p className="whitespace-pre-wrap">{x.text}</p>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      <AddendumFormDialog
        open={addendumFor !== null}
        onOpenChange={(open) => !open && setAddendumFor(null)}
        onAdded={() => void invalidateInpatient(queryClient)}
        save={(data) => addAddendum.mutateAsync({ id: addendumFor ?? '', data })}
        pending={addAddendum.isPending}
      />
    </div>
  );
}

function NoteEditor({
  admissionId,
  note,
  canSign,
  onDone,
}: {
  admissionId: string;
  note: EmrIpNote | null;
  canSign: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [noteId, setNoteId] = useState<string | null>(note?.id ?? null);
  const create = useCreateEmrIpNote();
  const update = useUpdateEmrIpNote();
  const sign = useSignEmrIpNote();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: note ? fromNote(note) : empty,
  });
  const type = useWatch({ control: form.control, name: 'type' });
  const departments = useListDepartmentOptions({ limit: 50 }, { query: { enabled: type === 'REFERRAL' } });
  const doctors = useListDoctorOptions({ limit: 50 }, { query: { enabled: type === 'REFERRAL' } });
  const busy = create.isPending || update.isPending || sign.isPending;

  /** Saves the draft (creates it the first time); returns its id, or null when it failed. */
  const save = async (v: Values): Promise<string | null> => {
    const body = {
      subjective: v.subjective,
      objective: v.objective,
      assessment: v.assessment,
      plan: v.plan,
      referToDepartmentId: v.type === 'REFERRAL' && v.referToDepartmentId ? v.referToDepartmentId : null,
      referToDoctorId: v.type === 'REFERRAL' && v.referToDoctorId ? v.referToDoctorId : null,
    };
    try {
      const saved = noteId
        ? await update.mutateAsync({ id: noteId, data: body })
        : await create.mutateAsync({ admissionId, data: { type: v.type, ...body } });
      setNoteId(saved.id);
      void invalidateInpatient(queryClient);
      return saved.id;
    } catch (err) {
      const top = applyApiError(form, err, { fields: { referToDepartmentId: true } });
      if (top) toast.error(wardErrorText(t, err));
      return null;
    }
  };
  const saveDraft = form.handleSubmit(async (v) => {
    if (await save(v)) toast.success(t('ward.ipNotes.saved'));
  });
  const saveAndSign = form.handleSubmit(async (v) => {
    const saved = await save(v);
    if (!saved) return;
    try {
      await sign.mutateAsync({ id: saved });
      toast.success(t('ward.ipNotes.signed'));
      void invalidateInpatient(queryClient);
      onDone();
    } catch (err) {
      toast.error(wardErrorText(t, err));
    }
  });

  return (
    <form
      aria-label={t('ward.ipNotes.editor')}
      className="space-y-3 rounded-lg border-2 border-clinical/40 bg-background p-4"
      onSubmit={(e) => void saveDraft(e)}
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          void saveDraft();
        } else if (e.key === 'Enter' && canSign) {
          e.preventDefault();
          void saveAndSign();
        }
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <FormField id={`${id}-type`} label={t('ward.ipNotes.typeLabel')}>
            <NativeSelect
              id={`${id}-type`}
              disabled={!!noteId}
              options={TYPES.map((x) => [x, t(`ward.ipNotes.type.${x}`)])}
              {...form.register('type')}
            />
          </FormField>
        </div>
        {type === 'REFERRAL' && (
          <>
            <div className="w-56">
              <FormField
                id={`${id}-dept`}
                label={t('ward.ipNotes.referDept')}
                error={form.formState.errors.referToDepartmentId}
              >
                <NativeSelect
                  id={`${id}-dept`}
                  emptyLabel="—"
                  options={(departments.data ?? []).map((d) => [d.id, d.name])}
                  {...form.register('referToDepartmentId')}
                />
              </FormField>
            </div>
            <div className="w-56">
              <FormField id={`${id}-doc`} label={t('ward.ipNotes.referDoctor')}>
                <NativeSelect
                  id={`${id}-doc`}
                  emptyLabel="—"
                  options={(doctors.data ?? []).map((d) => [d.id, `${d.name} · ${d.department.name}`])}
                  {...form.register('referToDoctorId')}
                />
              </FormField>
            </div>
          </>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {SOAP.map((k, i) => (
          <FormField key={k} id={`${id}-${k}`} label={t(`ward.ipNotes.soap.${k}`)}>
            <Textarea id={`${id}-${k}`} rows={4} autoFocus={i === 0} {...form.register(k)} />
          </FormField>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" className="min-h-11" disabled={busy}>
          {t('ward.ipNotes.saveDraft')} <kbd className="ml-1 text-xs text-muted-foreground">Ctrl+S</kbd>
        </Button>
        {canSign && (
          <Button type="button" className="min-h-11" disabled={busy} onClick={() => void saveAndSign()}>
            {t('ward.ipNotes.sign')}{' '}
            <kbd className="ml-1 rounded bg-primary-foreground/20 px-1 text-xs">Ctrl+Enter</kbd>
          </Button>
        )}
        <Button type="button" variant="ghost" className="min-h-11" disabled={busy} onClick={onDone}>
          {t('ward.ipNotes.close')}
        </Button>
      </div>
    </form>
  );
}
