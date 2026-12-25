import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { z } from 'zod';
import {
  addAssetPlan,
  approveCondemnAsset,
  assetLabelsPdf,
  disposeAsset,
  proposeCondemnAsset,
  raiseAssetTicket,
  updateAssetPlan,
  useGetAsset,
} from '@/api/generated/assets/assets';
import type { Asset } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { PrintPdfButton } from '@/features/billing/PrintButtons';
import { NativeSelect } from '@/features/materials/shared';
import { AssetBadge, AssetsTabs } from './shared';
import { TicketTable } from './TicketsPage';
import { useAssetAction } from './useAssetAction';
import { checklistLines, minutesText } from './utils';

/** /assets/:id: one device: cover, plans, open jobs, uptime, label print and the condemnation steps. */
export function AssetPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const has = usePermissions();
  const q = useGetAsset(id);
  const { busy, run } = useAssetAction();
  const [dialog, setDialog] = useState<'ticket' | 'plan' | 'condemn' | 'dispose' | null>(null);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const live = a.status !== 'CONDEMNED' && a.status !== 'DISPOSED';
  return (
    <div>
      <PageHeader
        title={`${a.name} · ${a.tag}`}
        description={[a.assetType, a.make, a.model, a.serialNo && `S/N ${a.serialNo}`, a.location].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AssetBadge value={a.criticality} group="criticality" />
            <AssetBadge value={a.status} />
            <PrintPdfButton load={() => assetLabelsPdf({ ids: a.id })} title={a.tag} label={t('assets.asset.printLabel')} variant="outline" />
          </div>
        }
      />
      <AssetsTabs />
      <dl className="mb-6 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">{t('assets.asset.cover')}</dt>
          <dd>
            {t(`assets.cover.${a.cover}`)}
            {a.cover === 'WARRANTY' && a.warrantyTo && (
              <>
                {' '}
                · <DateText value={a.warrantyTo} />
              </>
            )}
            {(a.cover === 'AMC' || a.cover === 'CMC') && a.amcTo && (
              <>
                {' '}
                · <DateText value={a.amcTo} />
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('assets.asset.uptime')}</dt>
          <dd>
            {a.uptime12m.uptimePct.toFixed(1)}% · {t('assets.asset.down', { time: minutesText(a.uptime12m.downMinutes) })}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('assets.f.cost')}</dt>
          <dd>{a.cost !== null ? <Money paise={a.cost} /> : '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('assets.f.installedOn')}</dt>
          <dd>{a.installedOn ? <DateText value={a.installedOn} /> : '—'}</dd>
        </div>
      </dl>
      {a.condemnReason && (
        <p className="mb-4 rounded-md bg-muted p-3 text-sm">
          {t('assets.asset.condemnBy', { name: a.condemnProposedBy?.name ?? '—' })}: {a.condemnReason}
          {a.condemnApprovedBy && ` · ${t('assets.asset.condemnApproved', { name: a.condemnApprovedBy.name })}`}
          {a.disposalRef && ` · ${t('assets.asset.disposedRef', { ref: a.disposalRef })}`}
        </p>
      )}
      <div className="mb-6 flex flex-wrap gap-2">
        {live && has('assets.ticket') && (
          <Button className="min-h-11" onClick={() => setDialog('ticket')}>
            {t('assets.report.raise')}
          </Button>
        )}
        {live && !a.condemnReason && has('assets.maintenance') && (
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('condemn')}>
            {t('assets.asset.condemn')}
          </Button>
        )}
        {a.condemnReason && a.status !== 'CONDEMNED' && a.status !== 'DISPOSED' && has('assets.condemn') && (
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => approveCondemnAsset(a.id), t('assets.asset.condemned'))}>
            {t('assets.asset.approveCondemn')}
          </Button>
        )}
        {a.status === 'CONDEMNED' && has('assets.condemn') && (
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog('dispose')}>
            {t('assets.asset.dispose')}
          </Button>
        )}
      </div>

      <section className="mb-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">{t('assets.asset.plans')}</h2>
          {live && has('assets.manage') && (
            <Button size="sm" variant="outline" className="min-h-11" onClick={() => setDialog('plan')}>
              {t('assets.asset.addPlan')}
            </Button>
          )}
        </div>
        {a.plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('assets.asset.noPlans')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('assets.tickets.type')}</TableHead>
                <TableHead>{t('assets.plan.every')}</TableHead>
                <TableHead>{t('assets.plan.nextDue')}</TableHead>
                <TableHead>{t('assets.plan.lastDone')}</TableHead>
                <TableHead>{t('assets.plan.checklist')}</TableHead>
                {has('assets.manage') && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {a.plans.map((p) => (
                <TableRow key={p.id} className={p.isActive ? '' : 'opacity-60'}>
                  <TableCell>{t(`assets.type.${p.kind}`)}</TableCell>
                  <TableCell>{t('assets.plan.monthsN', { count: p.months })}</TableCell>
                  <TableCell>
                    <DateText value={p.nextDue} />
                    {p.overdue && <span className="ml-2 text-xs font-semibold text-red-700">{t('assets.register.overdue')}</span>}
                  </TableCell>
                  <TableCell>{p.lastDoneOn ? <DateText value={p.lastDoneOn} /> : '—'}</TableCell>
                  <TableCell className="text-xs">{p.checklist.join(' · ') || '—'}</TableCell>
                  {has('assets.manage') && (
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => void run(() => updateAssetPlan(p.id, { isActive: !p.isActive }), t('assets.asset.planSaved'))}
                      >
                        {p.isActive ? t('assets.asset.pausePlan') : t('assets.asset.resumePlan')}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section>
        <h2 className="mb-2 font-semibold">{t('assets.asset.openTickets')}</h2>
        {a.openTickets.length === 0 ? <p className="text-sm text-muted-foreground">{t('assets.asset.noTickets')}</p> : <TicketTable tickets={a.openTickets} showAsset={false} />}
      </section>

      {dialog === 'ticket' && <RaiseDialog asset={a} onClose={() => setDialog(null)} />}
      {dialog === 'plan' && <PlanDialog asset={a} onClose={() => setDialog(null)} />}
      <ReasonDialog
        open={dialog === 'condemn'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('assets.asset.condemnTitle', { tag: a.tag })}
        confirmLabel={t('assets.asset.condemn')}
        pending={busy}
        onConfirm={(reason) => {
          setDialog(null);
          void run(() => proposeCondemnAsset(a.id, { reason }), t('assets.asset.proposed'));
        }}
      />
      <ReasonDialog
        open={dialog === 'dispose'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('assets.asset.disposeTitle', { tag: a.tag })}
        confirmLabel={t('assets.asset.dispose')}
        pending={busy}
        minLength={3}
        onConfirm={(disposalRef) => {
          setDialog(null);
          void run(() => disposeAsset(a.id, { disposalRef }), t('assets.asset.disposed'));
        }}
      />
    </div>
  );
}

const raiseSchema = z.object({ symptom: z.string().trim().min(5, 'assets.validation.symptom'), deviceDown: z.boolean() });

/** Report a fault on this device. "Device is down" makes it a P1 for a critical device and stops its uptime clock. */
export function RaiseDialog({ asset, onClose, onDone }: { asset: Pick<Asset, 'id' | 'name' | 'tag'>; onClose: () => void; onDone?: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAssetAction();
  const form = useForm<z.input<typeof raiseSchema>, unknown, z.output<typeof raiseSchema>>({
    resolver: zodResolver(raiseSchema),
    defaultValues: { symptom: '', deviceDown: false },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    const tk = await run(() => raiseAssetTicket(asset.id, v), t('assets.report.raised'));
    if (tk) {
      onDone?.();
      onClose();
    }
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('assets.report.title', { name: asset.name, tag: asset.tag })}</DialogTitle>
          </DialogHeader>
          <FormField id="raise-symptom" label={t('assets.report.symptom')} error={errors.symptom}>
            <Textarea id="raise-symptom" rows={3} autoFocus {...form.register('symptom')} />
          </FormField>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" {...form.register('deviceDown')} />
            {t('assets.report.deviceDown')}
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('assets.report.raise')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const planSchema = z.object({
  kind: z.enum(['PPM', 'CALIBRATION']),
  months: z.string().trim().regex(/^(?:[1-9]|[1-5]\d|60)$/, 'assets.validation.months'),
  nextDue: z.string().min(1, 'validation.required'),
  checklist: z.string(),
});

function PlanDialog({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAssetAction();
  const form = useForm<z.input<typeof planSchema>, unknown, z.output<typeof planSchema>>({
    resolver: zodResolver(planSchema),
    defaultValues: { kind: asset.plans.some((p) => p.kind === 'PPM') ? 'CALIBRATION' : 'PPM', months: '6', nextDue: '', checklist: '' },
  });
  const { errors } = form.formState;
  const kind = useWatch({ control: form.control, name: 'kind' });
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () => addAssetPlan(asset.id, { kind: v.kind, months: Number(v.months), nextDue: v.nextDue, checklist: checklistLines(v.checklist) }),
      t('assets.asset.planSaved'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('assets.asset.addPlan')}</DialogTitle>
          </DialogHeader>
          <FormField id="plan-kind" label={t('assets.tickets.type')}>
            <NativeSelect id="plan-kind" value={kind} onChange={(v) => form.setValue('kind', v as 'PPM' | 'CALIBRATION')}>
              <option value="PPM">{t('assets.type.PPM')}</option>
              <option value="CALIBRATION">{t('assets.type.CALIBRATION')}</option>
            </NativeSelect>
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="plan-months" label={t('assets.plan.months')} error={errors.months}>
              <Input id="plan-months" className="h-11" inputMode="numeric" {...form.register('months')} />
            </FormField>
            <FormField id="plan-due" label={t('assets.plan.nextDue')} error={errors.nextDue}>
              <Input id="plan-due" type="date" className="h-11" {...form.register('nextDue')} />
            </FormField>
          </div>
          <FormField id="plan-check" label={t('assets.plan.checklist')} hint={t('assets.plan.checklistHint')}>
            <Textarea id="plan-check" rows={4} {...form.register('checklist')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
