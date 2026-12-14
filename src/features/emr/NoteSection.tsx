import { FileText } from 'lucide-react';
import { useState } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useCreateEmrTemplate, useListEmrTemplates } from '@/api/generated/emr/emr';
import type { EmrNoteContent } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { addDays, showDate, todayIST } from '@/features/opd/utils';
import {
  addText,
  ADVICE_PHRASES,
  COMPLAINT_CHIPS,
  emrError,
  FOLLOW_UP_DAYS,
  ICD10,
  type ConsultValues,
} from './consult';
import { NameDialog } from './NameDialog';
import { Chips } from './RxGrid';

const TEXT_FIELDS = ['complaints', 'history', 'examination', 'diagnosis', 'advice'] as const;

/** The consultation note: complaints, history, examination, diagnosis (+ ICD-10), advice and follow-up. */
export function NoteSection({ form, readOnly }: { form: UseFormReturn<ConsultValues>; readOnly: boolean }) {
  const { t } = useTranslation();
  const { register, setValue, getValues, formState, control } = form;
  const errors = formState.errors;
  const [naming, setNaming] = useState(false);
  const templates = useListEmrTemplates(
    { type: 'NOTE' },
    { query: { staleTime: 60_000, enabled: !readOnly } },
  );
  const createTemplate = useCreateEmrTemplate();
  const followUp = useWatch({ control, name: 'followUpDate' });

  const append = (field: 'complaints' | 'advice', phrase: string, separator: ', ' | '\n') =>
    setValue(field, addText(getValues(field), phrase, separator), { shouldDirty: true });

  /** A template fills only the empty boxes: what the doctor already typed stays. */
  const apply = (content: EmrNoteContent) => {
    for (const f of TEXT_FIELDS) {
      const value = content[f];
      if (value && !getValues(f).trim()) setValue(f, value, { shouldDirty: true });
    }
    if (content.icd10Code && !getValues('icd10Code').trim()) {
      setValue('icd10Code', content.icd10Code, { shouldDirty: true });
    }
  };

  const saveTemplate = (name: string) => {
    const v = getValues();
    const icd = v.icd10Code.trim().toUpperCase();
    const content: EmrNoteContent = {
      complaints: v.complaints.trim(),
      history: v.history.trim(),
      examination: v.examination.trim(),
      diagnosis: v.diagnosis.trim(),
      icd10Code: ICD10.test(icd) ? icd : null,
      advice: v.advice.trim(),
    };
    createTemplate.mutate(
      { data: { type: 'NOTE', name, content } },
      {
        onSuccess: () => {
          toast.success(t('emr.note.templateSaved', { name }));
          setNaming(false);
          void templates.refetch();
        },
        onError: (err) => toast.error(emrError(t, err)),
      },
    );
  };

  const box = (field: (typeof TEXT_FIELDS)[number], rows: number, autoFocus = false) => (
    <FormField id={`note-${field}`} label={t(`emr.note.${field}`)} error={errors[field]}>
      <Textarea
        id={`note-${field}`}
        rows={rows}
        autoFocus={autoFocus}
        readOnly={readOnly}
        aria-invalid={!!errors[field]}
        lang={field === 'advice' ? 'hi' : undefined}
        {...register(field)}
      />
    </FormField>
  );

  return (
    <section aria-labelledby="note-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="note-title" className="text-lg font-semibold">
          {t('emr.note.title')}
        </h2>
        {!readOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="min-h-11">
                <FileText aria-hidden />
                {t('emr.note.templates')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(templates.data?.items ?? []).map((tpl) => (
                <DropdownMenuItem key={tpl.id} onSelect={() => apply(tpl.content as EmrNoteContent)}>
                  {tpl.name}
                </DropdownMenuItem>
              ))}
              {templates.data?.items.length === 0 && (
                <DropdownMenuItem disabled>{t('emr.note.noTemplates')}</DropdownMenuItem>
              )}
              <Can permission="emr.write">
                <DropdownMenuItem onSelect={() => setNaming(true)}>
                  {t('emr.note.saveTemplate')}
                </DropdownMenuItem>
              </Can>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {box('complaints', 2, !readOnly)}
      {!readOnly && (
        <Chips
          label={t('emr.note.complaintChips')}
          words={COMPLAINT_CHIPS.map((c) => t(`emr.complaint.${c}`))}
          onPick={(w) => append('complaints', w, ', ')}
        />
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {box('history', 3)}
        {box('examination', 3)}
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_10rem]">
        {box('diagnosis', 2)}
        <FormField id="note-icd" label={t('emr.note.icd')} error={errors.icd10Code}>
          <Input
            id="note-icd"
            className="font-mono uppercase"
            placeholder="J06.9"
            readOnly={readOnly}
            aria-invalid={!!errors.icd10Code}
            {...register('icd10Code')}
          />
        </FormField>
      </div>
      {box('advice', 3)}
      {!readOnly && (
        <Chips
          label={t('emr.note.adviceChips')}
          words={ADVICE_PHRASES}
          onPick={(w) => append('advice', w, '\n')}
        />
      )}
      <div className="flex flex-wrap items-end gap-2">
        <FormField id="note-follow-up" label={t('emr.note.followUp')}>
          <Input
            id="note-follow-up"
            type="date"
            className="w-44"
            min={todayIST()}
            readOnly={readOnly}
            {...register('followUpDate')}
          />
        </FormField>
        {!readOnly &&
          FOLLOW_UP_DAYS.map((d) => (
            <Button
              key={d}
              type="button"
              variant="outline"
              className="min-h-11"
              tabIndex={-1}
              onClick={() => setValue('followUpDate', addDays(todayIST(), d), { shouldDirty: true })}
            >
              {t('emr.note.inDays', { count: d })}
            </Button>
          ))}
        {readOnly && followUp && <span className="pb-3 text-sm">{showDate(followUp)}</span>}
      </div>
      <NameDialog
        open={naming}
        onOpenChange={setNaming}
        title={t('emr.note.saveTemplate')}
        pending={createTemplate.isPending}
        onConfirm={saveTemplate}
      />
    </section>
  );
}
