import { useQueryClient } from '@tanstack/react-query';
import { History, Repeat } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getGetEmrVisitSummaryQueryOptions, useGetEmrPatientHistory } from '@/api/generated/emr/emr';
import { ErrorState } from '@/components/hms/ErrorState';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { showDate } from '@/features/opd/utils';
import { emrError, fromItem, type RxLine } from './consult';

/**
 * The patient's last visits: date, doctor, complaint, diagnosis and medicines. "Repeat Rx" copies a past
 * prescription into today's (the full lines come from that visit's summary, with timing, route and instructions).
 */
export function PastVisits({
  patientId,
  visitId,
  canRepeat,
  onRepeat,
}: {
  patientId: string;
  visitId: string;
  canRepeat: boolean;
  onRepeat: (lines: RxLine[]) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState<string | null>(null);
  const history = useGetEmrPatientHistory(patientId, { limit: 6 }, { query: { staleTime: 60_000 } });
  const items = (history.data?.items ?? []).filter((h) => h.visit.id !== visitId).slice(0, 5);

  const repeat = async (pastVisitId: string) => {
    setLoading(pastVisitId);
    try {
      const past = await queryClient.fetchQuery(getGetEmrVisitSummaryQueryOptions(pastVisitId));
      onRepeat((past.prescription?.items ?? []).map(fromItem));
    } catch (err) {
      toast.error(emrError(t, err));
    } finally {
      setLoading(null);
    }
  };

  return (
    <section aria-labelledby="past-title" className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <History className="size-4 text-muted-foreground" aria-hidden />
        <h2 id="past-title" className="font-semibold">
          {t('emr.past.title')}
        </h2>
      </div>
      {history.isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('emr.past.none')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {items.map((h) => (
            <li key={h.visit.id} className="space-y-1 py-2">
              <p className="flex flex-wrap gap-x-2">
                <span className="font-medium">{showDate(h.visit.visitDate)}</span>
                <span className="text-muted-foreground">{h.visit.doctor.name}</span>
              </p>
              {h.note && (
                <p>
                  {h.note.diagnosis || h.note.complaints || t('emr.past.noNote')}
                  {h.note.icd10Code && <span className="ml-1 font-mono text-xs">({h.note.icd10Code})</span>}
                </p>
              )}
              {h.prescription && h.prescription.items.length > 0 && (
                <>
                  <ul className="text-muted-foreground">
                    {h.prescription.items.map((i, n) => (
                      <li key={n}>
                        {i.drugName} · {i.dose} · {i.frequency}
                        {i.durationDays ? ` · ${t('emr.past.days', { count: i.durationDays })}` : ''}
                      </li>
                    ))}
                  </ul>
                  {canRepeat && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-9"
                      disabled={loading !== null}
                      onClick={() => void repeat(h.visit.id)}
                    >
                      <Repeat aria-hidden />
                      {t('emr.past.repeat')}
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
