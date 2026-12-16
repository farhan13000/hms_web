import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import type { NursingTask } from '@/api/generated/model';
import {
  useCancelNursingTask,
  useCompleteNursingTask,
  useCreateNursingHandover,
  useCreateNursingNote,
  useCreateNursingTask,
  useListNursingHandovers,
  useListNursingNotes,
  useListNursingTasks,
} from '@/api/generated/nursing/nursing';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { invalidateNursing, wardErrorText } from './utils';

/**
 * The nurse's documentation (M03 W5): care tasks (add, done, cancel with a reason), nursing notes and the SBAR
 * handover at the end of a shift.
 */
export function NursingTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const has = usePermissions();
  const canWrite = live && has('nursing.notes.write');
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <TasksCard admissionId={admissionId} canWrite={canWrite} />
      <div className="space-y-4">
        <NotesCard admissionId={admissionId} canWrite={canWrite} />
        <HandoverCard admissionId={admissionId} canWrite={canWrite} />
      </div>
    </div>
  );
}

const taskSchema = z.object({
  title: z.string().trim().min(1, 'ward.tasks.titleRequired').max(300),
  dueAt: z.string(),
});

function TasksCard({ admissionId, canWrite }: { admissionId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [all, setAll] = useState(false);
  const tasks = useListNursingTasks(admissionId, { status: all ? 'ALL' : 'OPEN' });
  const create = useCreateNursingTask();
  const complete = useCompleteNursingTask();
  const cancel = useCancelNursingTask();
  const [cancelling, setCancelling] = useState<NursingTask | null>(null);
  const form = useForm({ resolver: zodResolver(taskSchema), defaultValues: { title: '', dueAt: '' } });
  const refresh = () => void invalidateNursing(queryClient);

  const submit = form.handleSubmit((v) =>
    create.mutate(
      {
        admissionId,
        data: { title: v.title, ...(v.dueAt ? { dueAt: new Date(v.dueAt).toISOString() } : {}) },
      },
      {
        onSuccess: () => {
          form.reset({ title: '', dueAt: '' });
          refresh();
        },
        onError: (err) => {
          const top = applyApiError(form, err, { fields: { title: true, dueAt: true } });
          if (top) toast.error(top);
        },
      },
    ),
  );

  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 rounded-lg border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="font-semibold">
          {t('ward.tasks.title')}
        </h2>
        <Button variant="ghost" className="min-h-11" onClick={() => setAll(!all)}>
          {all ? t('ward.tasks.showOpen') : t('ward.tasks.showAll')}
        </Button>
      </div>
      {canWrite && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void submit(e)}>
          <div className="min-w-48 flex-1">
            <FormField id={`${id}-title`} label={t('ward.tasks.new')} error={form.formState.errors.title}>
              <Input id={`${id}-title`} className="h-11" {...form.register('title')} />
            </FormField>
          </div>
          <div className="w-52">
            <FormField id={`${id}-due`} label={t('ward.tasks.dueAt')}>
              <Input id={`${id}-due`} type="datetime-local" className="h-11" {...form.register('dueAt')} />
            </FormField>
          </div>
          <Button type="submit" className="min-h-11" disabled={create.isPending}>
            {t('ward.tasks.add')}
          </Button>
        </form>
      )}
      {tasks.isPending ? (
        <Skeleton className="h-24" />
      ) : tasks.isError ? (
        <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
      ) : tasks.data.items.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground">{t('ward.tasks.empty')}</p>
      ) : (
        <ul className="divide-y">
          {tasks.data.items.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'font-medium',
                    task.status === 'DONE' && 'text-muted-foreground line-through',
                    task.status === 'CANCELLED' && 'text-muted-foreground line-through',
                  )}
                >
                  {task.title}
                </p>
                <p className="text-xs text-muted-foreground">
                  {task.dueAt && t('ward.tasks.due', { time: formatDateTime(task.dueAt) })}
                  {task.doneBy &&
                    task.doneAt &&
                    ` · ${t('ward.tasks.doneBy', { name: task.doneBy.name, time: formatDateTime(task.doneAt) })}`}
                  {task.cancelReason && ` · ${task.cancelReason}`}
                </p>
              </div>
              {task.status === 'OPEN' && task.overdue && (
                <StatusBadge tone="danger">{t('ward.tasks.overdue')}</StatusBadge>
              )}
              {task.status !== 'OPEN' && (
                <StatusBadge tone={task.status === 'DONE' ? 'success' : 'neutral'}>
                  {t(`ward.tasks.status.${task.status}`)}
                </StatusBadge>
              )}
              {canWrite && task.status === 'OPEN' && (
                <>
                  <Button
                    size="icon"
                    variant="outline"
                    className="size-11"
                    aria-label={t('ward.tasks.markDone', { title: task.title })}
                    disabled={complete.isPending}
                    onClick={() =>
                      complete.mutate(
                        { id: task.id, data: {} },
                        { onSuccess: refresh, onError: (err) => toast.error(wardErrorText(t, err)) },
                      )
                    }
                  >
                    <Check className="size-5" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-11"
                    aria-label={t('ward.tasks.cancel', { title: task.title })}
                    onClick={() => setCancelling(task)}
                  >
                    <X className="size-5" aria-hidden />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(open) => !open && setCancelling(null)}
        title={t('ward.tasks.cancelTitle')}
        description={cancelling?.title}
        confirmLabel={t('ward.tasks.cancelConfirm')}
        minLength={3}
        pending={cancel.isPending}
        onConfirm={(reason) =>
          cancelling &&
          cancel.mutate(
            { id: cancelling.id, data: { reason } },
            {
              onSuccess: () => {
                setCancelling(null);
                refresh();
              },
              onError: (err) => toast.error(wardErrorText(t, err)),
            },
          )
        }
      />
    </section>
  );
}

const noteSchema = z.object({ text: z.string().trim().min(1, 'ward.notes.textRequired').max(5000) });

function NotesCard({ admissionId, canWrite }: { admissionId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const notes = useListNursingNotes(admissionId);
  const create = useCreateNursingNote();
  const form = useForm({ resolver: zodResolver(noteSchema), defaultValues: { text: '' } });
  const submit = form.handleSubmit((v) =>
    create.mutate(
      { admissionId, data: { text: v.text } },
      {
        onSuccess: () => {
          form.reset({ text: '' });
          toast.success(t('ward.notes.saved'));
          void invalidateNursing(queryClient);
        },
        onError: (err) => {
          const top = applyApiError(form, err, { fields: { text: true } });
          if (top) toast.error(top);
        },
      },
    ),
  );
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 rounded-lg border bg-background p-4">
      <h2 id={`${id}-h`} className="font-semibold">
        {t('ward.notes.title')}
      </h2>
      {canWrite && (
        <form className="space-y-2" onSubmit={(e) => void submit(e)}>
          <FormField id={`${id}-text`} label={t('ward.notes.new')} error={form.formState.errors.text}>
            <Textarea
              id={`${id}-text`}
              rows={3}
              {...form.register('text')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
          </FormField>
          <Button type="submit" className="min-h-11" disabled={create.isPending}>
            {create.isPending ? t('common.saving') : t('ward.notes.save')}
          </Button>
        </form>
      )}
      {notes.isPending ? (
        <Skeleton className="h-20" />
      ) : notes.isError ? (
        <ErrorState error={notes.error} onRetry={() => void notes.refetch()} />
      ) : notes.data.items.length === 0 ? (
        <p className="text-center text-muted-foreground">{t('ward.notes.empty')}</p>
      ) : (
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {notes.data.items.map((n) => (
            <li key={n.id} className="rounded-md border p-2 text-sm">
              <p className="text-xs text-muted-foreground">
                {formatDateTime(n.eventAt)} · {t(`ward.shift.${n.shift}`)} · {n.author.name}
                {n.lateEntry && ` · ${t('ward.notes.late')}`}
              </p>
              <p className="whitespace-pre-wrap">{n.text}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SBAR = ['situation', 'background', 'assessment', 'recommendation'] as const;
const handoverSchema = z.object({
  situation: z.string().trim().min(1, 'ward.handover.situationRequired').max(2000),
  background: z.string().trim().max(2000),
  assessment: z.string().trim().max(2000),
  recommendation: z.string().trim().max(2000),
});

function HandoverCard({ admissionId, canWrite }: { admissionId: string; canWrite: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const list = useListNursingHandovers(admissionId);
  const create = useCreateNursingHandover();
  const [open, setOpen] = useState(false);
  const form = useForm({
    resolver: zodResolver(handoverSchema),
    defaultValues: { situation: '', background: '', assessment: '', recommendation: '' },
  });
  const submit = form.handleSubmit((v) =>
    create.mutate(
      { admissionId, data: v },
      {
        onSuccess: () => {
          form.reset();
          setOpen(false);
          toast.success(t('ward.handover.saved'));
          void invalidateNursing(queryClient);
        },
        onError: (err) => {
          const top = applyApiError(form, err, {
            fields: { situation: true, background: true, assessment: true, recommendation: true },
          });
          if (top) toast.error(top);
        },
      },
    ),
  );
  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 rounded-lg border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="font-semibold">
          {t('ward.handover.title')}
        </h2>
        {canWrite && !open && (
          <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
            {t('ward.handover.new')}
          </Button>
        )}
      </div>
      {open && (
        <form className="space-y-2" onSubmit={(e) => void submit(e)}>
          {SBAR.map((k, i) => (
            <FormField
              key={k}
              id={`${id}-${k}`}
              label={t(`ward.handover.${k}`)}
              error={form.formState.errors[k]}
            >
              <Textarea id={`${id}-${k}`} rows={2} autoFocus={i === 0} {...form.register(k)} />
            </FormField>
          ))}
          <div className="flex gap-2">
            <Button type="submit" className="min-h-11" disabled={create.isPending}>
              {create.isPending ? t('common.saving') : t('ward.handover.save')}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
      {list.isPending ? (
        <Skeleton className="h-20" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <p className="text-center text-muted-foreground">{t('ward.handover.empty')}</p>
      ) : (
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {list.data.items.map((h) => (
            <li key={h.id} className="rounded-md border p-2 text-sm">
              <p className="text-xs text-muted-foreground">
                {formatDateTime(h.createdAt)} · {t(`ward.shift.${h.shift}`)} · {h.givenBy.name}
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-2">
                {SBAR.filter((k) => h[k]).map((k) => (
                  <div key={k} className="contents">
                    <dt className="font-semibold">{t(`ward.handover.letter.${k}`)}</dt>
                    <dd className="whitespace-pre-wrap">{h[k]}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
