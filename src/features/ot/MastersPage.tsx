import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useListServiceOptions } from '@/api/generated/masters-services/masters-services';
import { useListDoctorOptions } from '@/api/generated/masters-doctors/masters-doctors';
import {
  createOtProcedure,
  createOtTheatre,
  grantOtPrivilege,
  updateOtPrivilege,
  updateOtProcedure,
  updateOtTheatre,
  useListOtPrivileges,
  useListOtProcedures,
  useListOtTheatres,
} from '@/api/generated/ot/ot';
import { useListPharmacyStores } from '@/api/generated/pharmacy-inpatient/pharmacy-inpatient';
import { problemOf } from '@/api/problem';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { NativeSelect } from '@/features/patients/fields';
import { OtTabs } from './OtTabs';
import { invalidateOt, num, otErrorText } from './utils';

/** OT masters (ot.master.manage): theatres (with their OT store), procedures (with fee services) and surgeon privileges. */
export function MastersPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('ot.masters.title')} description={t('ot.masters.description')} />
      <OtTabs />
      <div className="space-y-6">
        <TheatresSection />
        <ProceduresSection />
        <PrivilegesSection />
      </div>
    </>
  );
}

/** Save a master change: toast, reload the OT lists; field errors go back to the form. */
function useSave() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const save = async (fn: () => Promise<unknown>, done: string, onError?: (e: unknown) => void) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      await invalidateOt(queryClient);
      return true;
    } catch (e) {
      if (onError) onError(e);
      else toast.error(otErrorText(t, e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, save };
}

function TheatresSection() {
  const { t } = useTranslation();
  const id = useId();
  const theatres = useListOtTheatres({ includeInactive: 'true' });
  const stores = useListPharmacyStores({ type: 'OT', active: 'true' });
  const { busy, save } = useSave();
  const blank = { code: '', name: '', complex: '', storeId: '', emergencyReserved: false };
  const [v, setV] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const storeOptions = (stores.data?.items ?? []).map((s) => [s.id, `${s.code} · ${s.name}`] as [string, string]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.code.trim() || !v.name.trim()) return setError(t('ot.masters.errors.codeName'));
    setError(null);
    const ok = await save(
      () =>
        createOtTheatre({
          code: v.code.trim().toUpperCase(),
          name: v.name.trim(),
          ...(v.complex.trim() ? { complex: v.complex.trim() } : {}),
          emergencyReserved: v.emergencyReserved,
          storeId: v.storeId || null,
        }),
      t('ot.masters.theatreAdded'),
      (err) => setError(otErrorText(t, err)),
    );
    if (ok) setV(blank);
  };

  return (
    <section className="space-y-3" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="text-lg font-semibold">
        {t('ot.masters.theatres')}
      </h2>
      {theatres.isError ? (
        <ErrorState error={theatres.error} onRetry={() => void theatres.refetch()} />
      ) : !theatres.data ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('ot.masters.code')}</TableHead>
              <TableHead>{t('ot.masters.name')}</TableHead>
              <TableHead>{t('ot.masters.complex')}</TableHead>
              <TableHead>{t('ot.masters.store')}</TableHead>
              <TableHead>{t('ot.masters.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {theatres.data.map((th) => (
              <TableRow key={th.id}>
                <TableCell className="font-mono">{th.code}</TableCell>
                <TableCell>
                  {th.name}
                  {th.emergencyReserved && ` · ${t('ot.schedule.emergency')}`}
                </TableCell>
                <TableCell>{th.complex}</TableCell>
                <TableCell>
                  <NativeSelect
                    aria-label={t('ot.masters.storeOf', { name: th.name })}
                    value={th.store?.id ?? ''}
                    emptyLabel={t('ot.masters.noStore')}
                    options={storeOptions}
                    disabled={busy}
                    onChange={(e) =>
                      void save(() => updateOtTheatre(th.id, { storeId: e.target.value || null }), t('ot.masters.saved'))
                    }
                  />
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => void save(() => updateOtTheatre(th.id, { isActive: !th.isActive }), t('ot.masters.saved'))}
                  >
                    {th.isActive ? t('ot.masters.deactivate') : t('ot.masters.activate')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <form onSubmit={(e) => void add(e)} className="flex flex-wrap items-end gap-2 rounded-lg border p-3" noValidate>
        <Field className="w-28">
          <FieldLabel htmlFor={`${id}-code`}>{t('ot.masters.code')}</FieldLabel>
          <Input id={`${id}-code`} className="h-11" value={v.code} onChange={(e) => setV((x) => ({ ...x, code: e.target.value }))} />
        </Field>
        <Field className="w-48 grow">
          <FieldLabel htmlFor={`${id}-name`}>{t('ot.masters.name')}</FieldLabel>
          <Input id={`${id}-name`} className="h-11" value={v.name} onChange={(e) => setV((x) => ({ ...x, name: e.target.value }))} />
        </Field>
        <Field className="w-36">
          <FieldLabel htmlFor={`${id}-cx`}>{t('ot.masters.complex')}</FieldLabel>
          <Input id={`${id}-cx`} className="h-11" value={v.complex} onChange={(e) => setV((x) => ({ ...x, complex: e.target.value }))} />
        </Field>
        <Field className="w-48">
          <FieldLabel htmlFor={`${id}-st`}>{t('ot.masters.store')}</FieldLabel>
          <NativeSelect
            id={`${id}-st`}
            value={v.storeId}
            emptyLabel={t('ot.masters.noStore')}
            options={storeOptions}
            onChange={(e) => setV((x) => ({ ...x, storeId: e.target.value }))}
          />
        </Field>
        <label className="flex min-h-11 items-center gap-2">
          <Checkbox
            checked={v.emergencyReserved}
            onCheckedChange={(x) => setV((s) => ({ ...s, emergencyReserved: x === true }))}
          />
          {t('ot.masters.emergencyReserved')}
        </label>
        <Button type="submit" className="min-h-11" disabled={busy}>
          {t('ot.masters.addTheatre')}
        </Button>
        {error && <FieldError className="w-full">{error}</FieldError>}
      </form>
    </section>
  );
}

function ProceduresSection() {
  const { t } = useTranslation();
  const id = useId();
  const procedures = useListOtProcedures({ includeInactive: 'true' });
  const services = useListServiceOptions({ limit: 50 }, { query: { staleTime: 60_000 } });
  const { busy, save } = useSave();
  const blank = { code: '', name: '', minutes: '60', sideRequired: false, implantExpected: false, surgeonServiceId: '', anaesthetistServiceId: '' };
  const [v, setV] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const serviceOptions = (services.data ?? []).map((s) => [s.id, `${s.code} · ${s.name}`] as [string, string]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const minutes = num(v.minutes);
    if (!v.code.trim() || !v.name.trim()) return setError(t('ot.masters.errors.codeName'));
    if (minutes === undefined || minutes < 5) return setError(t('ot.request.errors.minutes'));
    setError(null);
    const ok = await save(
      () =>
        createOtProcedure({
          code: v.code.trim().toUpperCase(),
          name: v.name.trim(),
          defaultMinutes: Math.round(minutes),
          sideRequired: v.sideRequired,
          implantExpected: v.implantExpected,
          surgeonServiceId: v.surgeonServiceId || null,
          anaesthetistServiceId: v.anaesthetistServiceId || null,
        }),
      t('ot.masters.procedureAdded'),
      (err) => setError(problemOf(err)?.errors?.[0]?.message ?? otErrorText(t, err)),
    );
    if (ok) setV(blank);
  };

  return (
    <section className="space-y-3" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="text-lg font-semibold">
        {t('ot.masters.procedures')}
      </h2>
      {procedures.isError ? (
        <ErrorState error={procedures.error} onRetry={() => void procedures.refetch()} />
      ) : !procedures.data ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('ot.masters.code')}</TableHead>
              <TableHead>{t('ot.masters.name')}</TableHead>
              <TableHead>{t('ot.masters.minutes')}</TableHead>
              <TableHead>{t('ot.masters.fees')}</TableHead>
              <TableHead>{t('ot.masters.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {procedures.data.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-mono">{p.code}</TableCell>
                <TableCell>
                  {p.name}
                  {p.sideRequired && ` · ${t('ot.masters.sided')}`}
                  {p.implantExpected && ` · ${t('ot.masters.implant')}`}
                </TableCell>
                <TableCell className="tabular-nums">{p.defaultMinutes}</TableCell>
                <TableCell className="text-sm">
                  {[p.surgeonService?.code, p.anaesthetistService?.code].filter(Boolean).join(' · ') || '—'}
                </TableCell>
                <TableCell>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => void save(() => updateOtProcedure(p.id, { isActive: !p.isActive }), t('ot.masters.saved'))}
                  >
                    {p.isActive ? t('ot.masters.deactivate') : t('ot.masters.activate')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <form onSubmit={(e) => void add(e)} className="flex flex-wrap items-end gap-2 rounded-lg border p-3" noValidate>
        <Field className="w-28">
          <FieldLabel htmlFor={`${id}-code`}>{t('ot.masters.code')}</FieldLabel>
          <Input id={`${id}-code`} className="h-11" value={v.code} onChange={(e) => setV((x) => ({ ...x, code: e.target.value }))} />
        </Field>
        <Field className="w-48 grow">
          <FieldLabel htmlFor={`${id}-name`}>{t('ot.masters.name')}</FieldLabel>
          <Input id={`${id}-name`} className="h-11" value={v.name} onChange={(e) => setV((x) => ({ ...x, name: e.target.value }))} />
        </Field>
        <Field className="w-24">
          <FieldLabel htmlFor={`${id}-min`}>{t('ot.masters.minutes')}</FieldLabel>
          <Input id={`${id}-min`} inputMode="numeric" className="h-11" value={v.minutes} onChange={(e) => setV((x) => ({ ...x, minutes: e.target.value }))} />
        </Field>
        <Field className="w-56">
          <FieldLabel htmlFor={`${id}-ss`}>{t('ot.masters.surgeonFee')}</FieldLabel>
          <NativeSelect
            id={`${id}-ss`}
            value={v.surgeonServiceId}
            emptyLabel="—"
            options={serviceOptions}
            onChange={(e) => setV((x) => ({ ...x, surgeonServiceId: e.target.value }))}
          />
        </Field>
        <Field className="w-56">
          <FieldLabel htmlFor={`${id}-as`}>{t('ot.masters.anaesthetistFee')}</FieldLabel>
          <NativeSelect
            id={`${id}-as`}
            value={v.anaesthetistServiceId}
            emptyLabel="—"
            options={serviceOptions}
            onChange={(e) => setV((x) => ({ ...x, anaesthetistServiceId: e.target.value }))}
          />
        </Field>
        <label className="flex min-h-11 items-center gap-2">
          <Checkbox checked={v.sideRequired} onCheckedChange={(x) => setV((s) => ({ ...s, sideRequired: x === true }))} />
          {t('ot.masters.sided')}
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <Checkbox checked={v.implantExpected} onCheckedChange={(x) => setV((s) => ({ ...s, implantExpected: x === true }))} />
          {t('ot.masters.implant')}
        </label>
        <Button type="submit" className="min-h-11" disabled={busy}>
          {t('ot.masters.addProcedure')}
        </Button>
        {error && <FieldError className="w-full">{error}</FieldError>}
      </form>
    </section>
  );
}

function PrivilegesSection() {
  const { t } = useTranslation();
  const id = useId();
  const privileges = useListOtPrivileges({});
  const procedures = useListOtProcedures({});
  const doctors = useListDoctorOptions({ limit: 50 }, { query: { staleTime: 60_000 } });
  const { busy, save } = useSave();
  const [doctorId, setDoctorId] = useState('');
  const [procedureId, setProcedureId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const grant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorId || !procedureId) return setError(t('ot.masters.errors.privilege'));
    setError(null);
    const ok = await save(() => grantOtPrivilege({ doctorId, procedureId }), t('ot.masters.granted'), (err) =>
      setError(otErrorText(t, err)),
    );
    if (ok) setProcedureId('');
  };

  return (
    <section className="space-y-3" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="text-lg font-semibold">
        {t('ot.masters.privileges')}
      </h2>
      <form onSubmit={(e) => void grant(e)} className="flex flex-wrap items-end gap-2 rounded-lg border p-3" noValidate>
        <Field className="w-56">
          <FieldLabel htmlFor={`${id}-doc`}>{t('ot.masters.doctor')}</FieldLabel>
          <NativeSelect
            id={`${id}-doc`}
            value={doctorId}
            emptyLabel="—"
            options={(doctors.data ?? []).map((d) => [d.id, d.name])}
            onChange={(e) => setDoctorId(e.target.value)}
          />
        </Field>
        <Field className="w-64">
          <FieldLabel htmlFor={`${id}-proc`}>{t('ot.request.procedure')}</FieldLabel>
          <NativeSelect
            id={`${id}-proc`}
            value={procedureId}
            emptyLabel="—"
            options={(procedures.data ?? []).map((p) => [p.id, `${p.code} · ${p.name}`])}
            onChange={(e) => setProcedureId(e.target.value)}
          />
        </Field>
        <Button type="submit" className="min-h-11" disabled={busy}>
          {t('ot.masters.grant')}
        </Button>
        {error && <FieldError className="w-full">{error}</FieldError>}
      </form>
      {privileges.isError ? (
        <ErrorState error={privileges.error} onRetry={() => void privileges.refetch()} />
      ) : !privileges.data ? (
        <Skeleton className="h-24 w-full" />
      ) : privileges.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ot.masters.noPrivileges')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('ot.masters.doctor')}</TableHead>
              <TableHead>{t('ot.request.procedure')}</TableHead>
              <TableHead>{t('ot.masters.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {privileges.data.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{p.doctor.name}</TableCell>
                <TableCell>
                  {p.procedure.code} · {p.procedure.name}
                </TableCell>
                <TableCell className="flex items-center gap-2">
                  <StatusBadge tone={p.isActive ? 'success' : 'neutral'}>
                    {p.isActive ? t('ot.masters.active') : t('ot.masters.inactive')}
                  </StatusBadge>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => void save(() => updateOtPrivilege(p.id, { isActive: !p.isActive }), t('ot.masters.saved'))}
                  >
                    {p.isActive ? t('ot.masters.revoke') : t('ot.masters.restore')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
