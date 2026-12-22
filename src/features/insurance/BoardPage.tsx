import { Calculator, ClipboardList } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  useEstimateInsurance,
  useListInsurancePayers,
  useListPreauths,
} from '@/api/generated/insurance/insurance';
import type { InsuranceSplit, ListPreauths200Item } from '@/api/generated/model';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { bpToPercentText, parsePercentToBp, parseRupees } from '@/lib/rupees';
import { cn } from '@/lib/utils';
import { InsuranceNav } from './InsuranceNav';
import {
  BOARD_COLUMNS,
  boardColumns,
  docLabel,
  hoursSince,
  insuranceErrorText,
  lastStepAt,
  matches,
  URGENT,
} from './utils';

/**
 * /billing/insurance: the insurance desk's pre-auth board (spec W4 queues): one column per status, the most urgent
 * (queries and final authorisation at discharge) marked; each card opens the stay's insurance case.
 */
export function BoardPage() {
  const { t } = useTranslation();
  const waiting = useListPreauths({ limit: 200 }, { query: { refetchInterval: 30_000 } });
  const approved = useListPreauths(
    { status: 'APPROVED', limit: 200 },
    { query: { refetchInterval: 30_000 } },
  );
  const payers = useListInsurancePayers();
  const [payerId, setPayerId] = useState('');
  const [search, setSearch] = useState('');
  const [estimating, setEstimating] = useState(false);
  const loading = waiting.isPending || approved.isPending;
  const failed = waiting.isError ? waiting : approved.isError ? approved : null;
  const all = [...(waiting.data ?? []), ...(approved.data ?? [])].filter(
    (p) =>
      (!payerId || p.payer.id === payerId) &&
      matches([p.patient?.fullName, p.patient?.uhid, p.payer.name, p.payerRef], search),
  );
  const columns = boardColumns(all);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('insurance.board.title')}
        description={t('insurance.board.description')}
        actions={
          <Button variant="outline" className="min-h-11" onClick={() => setEstimating(true)}>
            <Calculator aria-hidden />
            {t('insurance.estimate.open')}
          </Button>
        }
      />
      <InsuranceNav />
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          autoFocus
          className="h-11 max-w-sm"
          aria-label={t('insurance.board.search')}
          placeholder={t('insurance.board.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <NativeSelect
          aria-label={t('insurance.board.payer')}
          className="max-w-xs"
          value={payerId}
          onChange={(e) => setPayerId(e.target.value)}
          emptyLabel={t('insurance.board.allPayers')}
          options={(payers.data ?? []).filter((p) => p.type !== 'TPA').map((p) => [p.id, p.name])}
        />
      </div>
      {loading ? (
        <Skeleton className="h-96 w-full" />
      ) : failed ? (
        <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
      ) : all.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t('insurance.board.none')} />
      ) : (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {BOARD_COLUMNS.map((status) => {
            const items = columns.get(status) ?? [];
            const urgent = URGENT.includes(status);
            return (
              <section
                key={status}
                aria-label={t(`insurance.preauthStatus.${status}`)}
                className={cn(
                  'rounded-lg border bg-muted/30 p-2',
                  urgent && items.length > 0 && 'border-amber-400',
                )}
              >
                <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">
                  {t(`insurance.preauthStatus.${status}`)}
                  <span className="rounded-full bg-background px-2 text-xs" data-testid={`count-${status}`}>
                    {items.length}
                  </span>
                </h2>
                <ul className="space-y-2">
                  {items.map((p) => (
                    <Card key={p.id} p={p} urgent={urgent} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {estimating && <EstimateDialog onClose={() => setEstimating(false)} />}
    </div>
  );
}

function Card({ p, urgent }: { p: ListPreauths200Item; urgent: boolean }) {
  const { t } = useTranslation();
  const hours = hoursSince(lastStepAt(p));
  return (
    <li>
      <Link
        to={`/billing/insurance/cases/${p.accountId}`}
        className="block min-h-11 rounded-md border bg-background p-2 text-sm hover:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="block font-medium">{p.patient?.fullName ?? t('ipBilling.unknownPatient')}</span>
        <span className="block text-xs text-muted-foreground">
          {p.patient?.uhid} · {p.payer.name}
        </span>
        <span className="mt-1 flex flex-wrap justify-between gap-1">
          <Money paise={p.approved > 0 ? p.approved : p.estimate} />
          <span
            className={cn(
              'text-xs',
              urgent && hours >= 2 ? 'font-semibold text-destructive' : 'text-muted-foreground',
            )}
          >
            {t('insurance.board.hours', { count: hours })}
          </span>
        </span>
        {p.missingDocs.length > 0 && (
          <span className="mt-1 block text-xs text-amber-800">
            {t('insurance.preauth.missing')} {p.missingDocs.map((k) => docLabel(t, k)).join(', ')}
          </span>
        )}
      </Link>
    </li>
  );
}

const CATEGORIES = ['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'DELUXE', 'SUITE', 'ICU'] as const;

/** The admission desk's estimate (spec W2 step 3): a room above the cap shows what the patient pays. */
function EstimateDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const estimate = useEstimateInsurance();
  const [v, setV] = useState({
    roomRentCap: '',
    sumInsured: '',
    copay: '0',
    proportionate: true,
    category: 'PRIVATE',
    roomRatePerDay: '',
    days: '3',
    associated: '',
    other: '',
  });
  const [result, setResult] = useState<InsuranceSplit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [k]: e.target.value });
  const money = (s: string) => (s.trim() ? parseRupees(s) : 0);
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={t('insurance.estimate.title')}
      description={t('insurance.estimate.description')}
      submitLabel={t('insurance.estimate.work')}
      pending={estimate.isPending}
      onSubmit={() => {
        setError(null);
        const rate = money(v.roomRatePerDay);
        const days = Number(v.days);
        const copayBp = parsePercentToBp(v.copay);
        const [cap, si, assoc, other] = [v.roomRentCap, v.sumInsured, v.associated, v.other].map(money);
        if (
          !rate ||
          !Number.isInteger(days) ||
          days < 1 ||
          copayBp === null ||
          [cap, si, assoc, other].includes(null)
        ) {
          setError(t('insurance.estimate.errors.fill'));
          return;
        }
        estimate
          .mutateAsync({
            data: {
              roomRentCap: cap || null,
              sumInsured: si || null,
              copayBp,
              proportionate: v.proportionate,
              category: v.category,
              roomRatePerDay: rate,
              days,
              associated: assoc ?? 0,
              other: other ?? 0,
            },
          })
          .then(setResult, (err: unknown) => setError(insuranceErrorText(t, err)));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id={`${id}-cat`} label={t('insurance.estimate.category')}>
          <NativeSelect
            id={`${id}-cat`}
            value={v.category}
            onChange={set('category')}
            options={CATEGORIES.map((c) => [c, t(`insurance.bedCategory.${c}`)])}
          />
        </FormField>
        <FormField id={`${id}-rate`} label={t('insurance.estimate.roomRate')}>
          <RupeeInput id={`${id}-rate`} autoFocus value={v.roomRatePerDay} onChange={set('roomRatePerDay')} />
        </FormField>
        <FormField id={`${id}-days`} label={t('insurance.estimate.days')}>
          <Input
            id={`${id}-days`}
            className="h-11"
            inputMode="numeric"
            value={v.days}
            onChange={set('days')}
          />
        </FormField>
        <FormField
          id={`${id}-assoc`}
          label={t('insurance.estimate.associated')}
          hint={t('insurance.estimate.associatedHint')}
        >
          <RupeeInput id={`${id}-assoc`} value={v.associated} onChange={set('associated')} />
        </FormField>
        <FormField
          id={`${id}-other`}
          label={t('insurance.estimate.other')}
          hint={t('insurance.estimate.otherHint')}
        >
          <RupeeInput id={`${id}-other`} value={v.other} onChange={set('other')} />
        </FormField>
        <FormField
          id={`${id}-cap`}
          label={t('insurance.policy.roomCapPerDay')}
          hint={t('insurance.policy.blankNoCap')}
        >
          <RupeeInput id={`${id}-cap`} value={v.roomRentCap} onChange={set('roomRentCap')} />
        </FormField>
        <FormField
          id={`${id}-si`}
          label={t('insurance.policy.sumInsured')}
          hint={t('insurance.policy.blankNoLimit')}
        >
          <RupeeInput id={`${id}-si`} value={v.sumInsured} onChange={set('sumInsured')} />
        </FormField>
        <FormField id={`${id}-copay`} label={t('insurance.policy.copayPct')}>
          <Input
            id={`${id}-copay`}
            className="h-11"
            inputMode="decimal"
            value={v.copay}
            onChange={set('copay')}
          />
        </FormField>
        <label className="flex min-h-11 items-center gap-2 self-end">
          <input
            type="checkbox"
            className="size-5"
            checked={v.proportionate}
            onChange={(e) => setV({ ...v, proportionate: e.target.checked })}
          />
          {t('insurance.policy.proportionateLabel')}
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {result && (
        <dl className="divide-y rounded-md border p-3 text-sm" aria-label={t('insurance.estimate.result')}>
          <Line label={t('insurance.split.billable')} paise={result.total} />
          {result.roomDifference > 0 && (
            <Line label={t('insurance.split.roomDifference')} paise={-result.roomDifference} />
          )}
          {result.proportionateDeduction > 0 && (
            <Line
              label={t('insurance.split.proportionate', { pct: bpToPercentText(result.ratioBp) })}
              paise={-result.proportionateDeduction}
            />
          )}
          {result.copay > 0 && <Line label={t('insurance.split.copay')} paise={-result.copay} />}
          {result.overLimit > 0 && <Line label={t('insurance.split.overLimit')} paise={-result.overLimit} />}
          <Line label={t('insurance.estimate.insurerPays')} paise={result.payer} strong />
          <Line
            label={t('insurance.split.patient')}
            paise={result.patient}
            strong
            testId="estimate-patient"
          />
        </dl>
      )}
    </FormDialog>
  );
}

function Line({
  label,
  paise,
  strong,
  testId,
}: {
  label: string;
  paise: number;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <div className={cn('flex justify-between gap-4 py-1', strong && 'font-semibold')} data-testid={testId}>
      <dt>{label}</dt>
      <dd>
        <Money paise={paise} />
      </dd>
    </div>
  );
}
