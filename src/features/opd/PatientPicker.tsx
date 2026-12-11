import { Search, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListOpdVisits } from '@/api/generated/opd/opd';
import type { DoctorOption } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { Money } from '@/components/hms/Money';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { ageSex } from '@/features/patients/display';
import { usePatientSearch } from '@/features/patients/usePatientSearch';
import { addDays, showDate, todayIST } from './utils';

/**
 * Find the patient for a booking: one box for UHID, mobile or name (scanners type the UHID and Enter). Enter takes
 * the first match. "Register new" opens the W04 form, which comes back here with the new patient.
 */
export function PatientPicker({ onPick }: { onPick: (patientId: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const { q, enabled, query, items } = usePatientSearch(text);
  const live = items.filter((p) => !p.mergedInto);
  return (
    <div className="space-y-2">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (live[0]) onPick(live[0].id);
        }}
      >
        <InputGroup className="h-12">
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            autoFocus
            autoComplete="off"
            aria-label={t('opd.patient.search')}
            placeholder={t('patients.search.placeholder')}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </InputGroup>
      </form>
      {enabled && (
        <ul aria-label={t('opd.patient.results')} className="divide-y rounded-md border">
          {live.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onPick(p.id)}
                className="flex min-h-11 w-full flex-wrap items-baseline gap-x-3 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="font-medium">{p.fullName}</span>
                <span className="font-mono text-sm">{p.uhid}</span>
                <span className="text-sm text-muted-foreground">
                  {ageSex(t, p)} · {p.mobileMasked}
                </span>
              </button>
            </li>
          ))}
          {query.isFetched && live.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {t('patients.search.noResults', { q })}
            </li>
          )}
        </ul>
      )}
      <Can permission="patient.create">
        <Button asChild variant="outline" className="min-h-11">
          <Link to={`/registration/new?q=${encodeURIComponent(q)}`}>
            <UserPlus aria-hidden />
            {t('opd.patient.register')}
          </Link>
        </Button>
      </Can>
    </div>
  );
}

/**
 * What this doctor will charge the patient (spec W2 note 1, so there is no argument at the counter): the follow-up
 * fee until the end of the window after the last full-fee visit, once; otherwise the consultation fee. The API
 * decides at check-in; this is the same rule shown in advance.
 */
export function FeeHint({ patientId, doctor }: { patientId: string; doctor: DoctorOption }) {
  const { t } = useTranslation();
  const visits = useListOpdVisits({ patientId, limit: 50 }, { query: { staleTime: 30_000 } });
  if (!visits.data) return null;
  const today = todayIST();
  const mine = visits.data.items.filter((v) => v.doctor.id === doctor.id && v.status !== 'NO_SHOW');
  const lastFull = mine.find((v) => v.fee.kind === 'FULL');
  const until = lastFull ? addDays(lastFull.visitDate, doctor.followUpDays) : null;
  const used = lastFull && mine.some((v) => v.fee.followUpOfVisitId === lastFull.id);
  const followUp = !!until && until >= today && !used;
  return (
    <p className="rounded-md bg-muted px-3 py-2 text-sm" data-testid="fee-hint">
      {followUp ? (
        <>
          {t('opd.fee.followUpUntil', { date: showDate(until) })}: <Money paise={doctor.followUpFee} />
        </>
      ) : (
        <>
          {t('opd.fee.full')}: <Money paise={doctor.consultationFee} />
        </>
      )}
    </p>
  );
}
