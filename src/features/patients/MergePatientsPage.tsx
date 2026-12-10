import { useQueryClient } from '@tanstack/react-query';
import { GitMerge } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { getGetPatientQueryKey, useGetPatient, useMergePatients } from '@/api/generated/patients/patients';
import type { Patient } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ageSex, patientPath, relativeLine } from './display';
import { usePatientSearch } from './usePatientSearch';

const MIN_REASON = 5;

/**
 * /patients/merge (patient.merge): pick two records of the same person, compare them side by side, choose the
 * one to keep (default: the older UHID, spec BR-10), give a reason, confirm. The other record becomes "merged"
 * and opens the kept one from then on.
 */
export function MergePatientsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [aId, setAId] = useState(params.get('a') ?? '');
  const [bId, setBId] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonId = useId();
  const merge = useMergePatients();

  const a = useGetPatient(aId, { query: { enabled: !!aId, retry: false } });
  const b = useGetPatient(bId, { query: { enabled: !!bId, retry: false } });
  const both = a.data && b.data ? [a.data, b.data] : null;
  const older = both ? [...both].sort((x, y) => x.createdAt.localeCompare(y.createdAt))[0]! : null;
  const survivorId = chosen ?? older?.id ?? '';
  const survivor = both?.find((p) => p.id === survivorId);
  const other = both?.find((p) => p.id !== survivorId);
  const tooShort = reason.trim().length < MIN_REASON;

  const run = () => {
    if (!survivor || !other) return;
    setError(null);
    merge.mutate(
      { id: survivor.id, data: { otherPatientId: other.id, reason: reason.trim(), survivorId: survivor.id } },
      {
        onSuccess: async (res) => {
          setConfirming(false);
          toast.success(t('patients.merge.done', { kept: res.survivor.uhid, merged: res.merged.uhid }));
          await queryClient.invalidateQueries({ queryKey: getGetPatientQueryKey(other.id) });
          queryClient.setQueryData(getGetPatientQueryKey(res.survivor.id), res.survivor);
          void navigate(patientPath(res.survivor.id));
        },
        onError: (err) => {
          setConfirming(false);
          const code = problemOf(err)?.code;
          setError(
            code === 'PATIENT_MERGED'
              ? t('patients.merge.alreadyMerged')
              : code === 'MERGE_SAME_PATIENT'
                ? t('patients.merge.same')
                : isNetworkError(err)
                  ? t('errors.network')
                  : (problemOf(err)?.detail ?? t('errors.generic')),
          );
        },
      },
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={t('patients.merge.title')} description={t('patients.merge.description')} />
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Picker
          label={t('patients.merge.first')}
          patient={a.data}
          loading={a.isLoading}
          exclude={bId}
          onPick={(id) => {
            setAId(id);
            setChosen(null);
          }}
        />
        <Picker
          label={t('patients.merge.second')}
          patient={b.data}
          loading={b.isLoading}
          exclude={aId}
          onPick={(id) => {
            setBId(id);
            setChosen(null);
          }}
        />
      </div>

      {both && (
        <>
          <fieldset className="space-y-2">
            <legend className="font-semibold">{t('patients.merge.keep')}</legend>
            <div className="grid gap-4 md:grid-cols-2">
              {both.map((p) => (
                <label
                  key={p.id}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-lg border p-4',
                    p.id === survivorId && 'border-access ring-2 ring-access/30',
                  )}
                >
                  <input
                    type="radio"
                    name="survivor"
                    className="mt-1 size-4"
                    checked={p.id === survivorId}
                    onChange={() => setChosen(p.id)}
                    aria-label={t('patients.merge.keepThis', { uhid: p.uhid })}
                  />
                  <Summary patient={p} isOlder={p.id === older?.id} />
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-sm text-muted-foreground">
            {t('patients.merge.effect', { kept: survivor?.uhid, merged: other?.uhid })}
          </p>
          <Field data-invalid={touched && tooShort}>
            <FieldLabel htmlFor={reasonId}>{t('reason.label')}</FieldLabel>
            <Textarea
              id={reasonId}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={touched && tooShort}
              placeholder={t('patients.merge.reasonPlaceholder')}
            />
            {touched && tooShort && <FieldError>{t('reason.required', { min: MIN_REASON })}</FieldError>}
          </Field>
          <div className="flex justify-end">
            <Button
              className="min-h-11"
              variant="destructive"
              onClick={() => {
                setTouched(true);
                if (!tooShort) setConfirming(true);
              }}
            >
              <GitMerge aria-hidden />
              {t('patients.merge.submit')}
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('patients.merge.confirmTitle')}
        description={t('patients.merge.confirmText', { kept: survivor?.uhid, merged: other?.uhid })}
        confirmLabel={t('patients.merge.submit')}
        destructive
        pending={merge.isPending}
        onConfirm={run}
      />
    </div>
  );
}

function Summary({ patient: p, isOlder }: { patient: Patient; isOlder: boolean }) {
  const { t } = useTranslation();
  const rows: [string, string | null][] = [
    [t('patients.fields.dateOfBirth'), formatDate(`${p.dateOfBirth}T00:00:00+05:30`)],
    [t('patients.fields.relativeName'), relativeLine(t, p)],
    [t('patients.fields.mobile'), p.mobile],
    [t('patients.details.address'), [p.addressLine, p.city, p.pincode].filter(Boolean).join(', ') || null],
    [t('patients.details.registered'), formatDate(p.createdAt)],
  ];
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <p className="text-base font-semibold">{p.fullName}</p>
      <p className="font-mono">{p.uhid}</p>
      <p className="text-muted-foreground">
        {ageSex(t, p)}
        {isOlder ? ` · ${t('patients.merge.older')}` : ''}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pt-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Choose one patient by search; shows the choice with a Change button. */
function Picker({
  label,
  patient,
  loading,
  exclude,
  onPick,
}: {
  label: string;
  patient: Patient | undefined;
  loading: boolean;
  exclude: string;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState('');
  const [changing, setChanging] = useState(false);
  const { enabled, items } = usePatientSearch(text);
  const results = items.filter((p) => p.id !== exclude && !p.mergedInto);

  if (loading) return <Skeleton className="h-32 w-full" />;
  if (patient && !changing) {
    return (
      <div className="space-y-2 rounded-lg border p-4">
        <p className="text-sm font-semibold text-muted-foreground">{label}</p>
        <p className="font-medium">{patient.fullName}</p>
        <p className="font-mono text-sm">{patient.uhid}</p>
        <Button variant="outline" className="min-h-11" onClick={() => setChanging(true)}>
          {t('patients.merge.change')}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border p-4">
      <Field>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <Input
          id={id}
          type="search"
          className="h-11"
          autoComplete="off"
          placeholder={t('patients.search.placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      {enabled && (
        <ul className="space-y-1" aria-label={t('patients.search.results')}>
          {results.length === 0 ? (
            <li className="text-sm text-muted-foreground">
              {t('patients.search.noResults', { q: text.trim() })}
            </li>
          ) : (
            results.slice(0, 8).map((p) => (
              <li key={p.id}>
                <Button
                  variant="ghost"
                  className="h-auto min-h-11 w-full justify-start text-left"
                  onClick={() => {
                    setChanging(false);
                    setText('');
                    onPick(p.id);
                  }}
                >
                  <span>
                    <span className="font-medium">{p.fullName}</span>{' '}
                    <span className="font-mono text-xs text-muted-foreground">{p.uhid}</span>
                    <span className="block text-xs text-muted-foreground">
                      {ageSex(t, p)} · {p.mobileMasked}
                    </span>
                  </span>
                </Button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
