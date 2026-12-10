import { Check } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGetPatient } from '@/api/generated/patients/patients';
import type { ProblemCandidatesItem } from '@/api/generated/model';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { ageSex, scoreTone } from './display';
import { ageOf, type PatientFormValues } from './schemas';

const MIN_REASON = 5;

/**
 * Spec W3: "This patient seems to be registered already". Side-by-side compare with ✓ on the fields that matched;
 * "Use this patient" is the default (Enter); "Create anyway" needs a reason, which goes to the audit log.
 */
export function DuplicateDialog({
  candidates,
  entered,
  pending,
  onUseExisting,
  onCreateAnyway,
  onClose,
}: {
  candidates: ProblemCandidatesItem[];
  entered: PatientFormValues;
  pending: boolean;
  onUseExisting: (patientId: string) => void;
  onCreateAnyway: (reason: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const reasonId = useId();
  const [selected, setSelected] = useState(candidates[0]?.patientId ?? '');
  const [askReason, setAskReason] = useState(false);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const tooShort = reason.trim().length < MIN_REASON;
  const candidate = candidates.find((c) => c.patientId === selected) ?? candidates[0];

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('patients.duplicate.title')}</DialogTitle>
          <DialogDescription>{t('patients.duplicate.description')}</DialogDescription>
        </DialogHeader>

        {candidates.length > 1 && (
          <div
            role="radiogroup"
            aria-label={t('patients.duplicate.candidates')}
            className="flex flex-wrap gap-2"
          >
            {candidates.map((c) => (
              <Button
                key={c.patientId}
                type="button"
                role="radio"
                aria-checked={c.patientId === selected}
                variant={c.patientId === selected ? 'default' : 'outline'}
                className="min-h-11"
                onClick={() => setSelected(c.patientId)}
              >
                {c.fullName} · {c.uhid}
              </Button>
            ))}
          </div>
        )}

        {candidate && <Compare candidate={candidate} entered={entered} />}

        {askReason && (
          <form
            id={`${reasonId}-form`}
            onSubmit={(e) => {
              e.preventDefault();
              setTouched(true);
              if (!tooShort) onCreateAnyway(reason.trim());
            }}
          >
            <Field data-invalid={touched && tooShort}>
              <FieldLabel htmlFor={reasonId}>{t('patients.duplicate.reasonLabel')}</FieldLabel>
              <Textarea
                id={reasonId}
                autoFocus
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('patients.duplicate.reasonPlaceholder')}
                aria-invalid={touched && tooShort}
              />
              {touched && tooShort && <FieldError>{t('reason.required', { min: MIN_REASON })}</FieldError>}
            </Field>
          </form>
        )}

        <DialogFooter className="flex-wrap gap-2">
          {askReason ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={pending}
                onClick={() => setAskReason(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                form={`${reasonId}-form`}
                variant="destructive"
                className="min-h-11"
                disabled={pending}
              >
                {pending ? t('common.saving') : t('patients.duplicate.confirmCreate')}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setAskReason(true)}>
                {t('patients.duplicate.createAnyway')}
              </Button>
              <Button
                type="button"
                autoFocus
                className="min-h-11"
                disabled={!candidate}
                onClick={() => candidate && onUseExisting(candidate.patientId)}
              >
                {t('patients.duplicate.useExisting')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Field / what you entered / the existing record, with ✓ where the API said it matched. */
function Compare({ candidate, entered }: { candidate: ProblemCandidatesItem; entered: PatientFormValues }) {
  const { t } = useTranslation();
  const existing = useGetPatient(candidate.patientId);
  const p = existing.data;
  const matched = new Set(candidate.matched);
  const enteredName = [entered.firstName, entered.middleName, entered.lastName]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
  const enteredAge = ageOf(entered);
  const rows: { key: string; label: string; mine: string; theirs: string | undefined; hit: boolean }[] = [
    {
      key: 'name',
      label: t('patients.duplicate.name'),
      mine: enteredName,
      theirs: p?.fullName ?? candidate.fullName,
      hit: matched.has('name'),
    },
    {
      key: 'dob',
      label: t('patients.fields.dateOfBirth'),
      mine:
        entered.dobSource === 'dob'
          ? entered.dateOfBirth
          : t('patients.duplicate.ageOnly', { age: enteredAge ?? '' }),
      theirs: p && (p.dobEstimated ? t('patients.duplicate.ageOnly', { age: p.ageYears }) : p.dateOfBirth),
      hit: matched.has('dob') || matched.has('dobYear'),
    },
    {
      key: 'gender',
      label: t('patients.fields.gender'),
      mine: entered.gender ? t(`patients.gender.${entered.gender}`) : '',
      theirs: p && t(`patients.gender.${p.gender}`),
      hit: matched.has('gender'),
    },
    {
      key: 'relativeName',
      label: t('patients.fields.relativeName'),
      mine: entered.relativeName,
      theirs: p?.relativeName ?? '',
      hit: matched.has('relativeName'),
    },
    {
      key: 'mobile',
      label: t('patients.fields.mobile'),
      mine: entered.mobile,
      theirs: p?.mobile,
      hit: matched.has('mobile'),
    },
    {
      key: 'pincode',
      label: t('patients.fields.pincode'),
      mine: entered.pincode,
      theirs: p?.pincode ?? '',
      hit: matched.has('pincode'),
    },
  ];

  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-mono font-semibold">{candidate.uhid}</span>
        {p && <span className="text-muted-foreground">{ageSex(t, p)}</span>}
        <StatusBadge tone={scoreTone(candidate.score)}>
          {t('patients.duplicate.score', { score: candidate.score })}
        </StatusBadge>
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-2 font-medium">{t('patients.duplicate.field')}</th>
            <th className="py-2 font-medium">{t('patients.duplicate.entered')}</th>
            <th className="py-2 font-medium">{t('patients.duplicate.existing')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={cn('border-b last:border-0', r.hit && 'bg-amber-50')}>
              <th scope="row" className="py-2 pr-2 text-left font-medium">
                <span className="inline-flex items-center gap-1">
                  {r.hit && (
                    <Check className="size-4 text-amber-700" aria-label={t('patients.duplicate.matched')} />
                  )}
                  {r.label}
                </span>
              </th>
              <td className="py-2 pr-2">{r.mine || '—'}</td>
              <td className="py-2">
                {r.theirs === undefined && existing.isLoading ? (
                  <Skeleton className="h-4 w-24" />
                ) : (
                  r.theirs || '—'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
