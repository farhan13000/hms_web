import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { z } from 'zod';
import { cancelAssetTicket, resolveAssetTicket, respondAssetTicket, useListAssetTickets } from '@/api/generated/assets/assets';
import type { AssetTicket, ListAssetTicketsStatus, ListAssetTicketsType } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { ListShell, NativeSelect, Pager } from '@/features/materials/shared';
import { AssetBadge, AssetsTabs } from './shared';
import { useAssetAction } from './useAssetAction';
import { isoDay, TICKET_STATUSES, TICKET_TYPES } from './utils';

const PAGE = 25;

/** /assets/tickets: breakdown, PPM and calibration jobs for biomedical engineering, P1 first. */
export function TicketsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'' | ListAssetTicketsStatus>('');
  const [type, setType] = useState<'' | ListAssetTicketsType>('');
  const [page, setPage] = useState(1);
  const q = useListAssetTickets(
    { status: status || undefined, type: type || undefined, open: status ? undefined : 'true', page, pageSize: PAGE },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader title={t('assets.tickets.title')} description={t('assets.tickets.text')} />
      <AssetsTabs />
      <div className="mb-3 flex flex-wrap gap-3">
        <NativeSelect
          className="w-48"
          label={t('materials.common.status')}
          value={status}
          onChange={(v) => {
            setStatus(v as ListAssetTicketsStatus | '');
            setPage(1);
          }}
        >
          <option value="">{t('assets.tickets.openOnly')}</option>
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`assets.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          className="w-48"
          label={t('assets.tickets.type')}
          value={type}
          onChange={(v) => {
            setType(v as ListAssetTicketsType | '');
            setPage(1);
          }}
        >
          <option value="">{t('materials.common.allStatuses')}</option>
          {TICKET_TYPES.map((s) => (
            <option key={s} value={s}>
              {t(`assets.type.${s}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('assets.tickets.empty')}>
        <TicketTable tickets={q.data?.items ?? []} />
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
    </div>
  );
}

/** Tickets with their actions; used on the board and on an asset's page. */
export function TicketTable({ tickets, showAsset = true }: { tickets: AssetTicket[]; showAsset?: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const { busy, run } = useAssetAction();
  const [dialog, setDialog] = useState<{ kind: 'respond' | 'resolve' | 'cancel'; ticket: AssetTicket } | null>(null);
  const engineer = has('assets.maintenance');
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('assets.tickets.no')}</TableHead>
            {showAsset && <TableHead>{t('assets.tickets.asset')}</TableHead>}
            <TableHead>{t('assets.tickets.what')}</TableHead>
            <TableHead>{t('assets.tickets.when')}</TableHead>
            <TableHead>{t('materials.common.status')}</TableHead>
            {engineer && <TableHead />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {tickets.map((tk) => {
            const open = tk.status === 'OPEN' || tk.status === 'IN_PROGRESS';
            return (
              <TableRow key={tk.id}>
                <TableCell>
                  <span className="font-mono">{tk.ticketNo}</span>
                  <div className="mt-1 flex gap-1">
                    <AssetBadge value={tk.priority} group="priority" />
                    <AssetBadge value={tk.type} group="type" />
                  </div>
                </TableCell>
                {showAsset && (
                  <TableCell>
                    <Link className="underline underline-offset-2" to={`/assets/${tk.asset.id}`}>
                      {tk.asset.name}
                    </Link>
                    <div className="font-mono text-xs text-muted-foreground">
                      {tk.asset.tag}
                      {tk.asset.location && ` · ${tk.asset.location}`}
                    </div>
                  </TableCell>
                )}
                <TableCell className="max-w-xs">
                  {tk.symptom ??
                    (tk.dueOn ? (
                      <>
                        {t('assets.tickets.dueOn')} <DateText value={tk.dueOn} />
                      </>
                    ) : (
                      '—'
                    ))}
                  {tk.tookDown && <div className="text-xs font-semibold text-red-700">{t('assets.tickets.deviceDown')}</div>}
                  {tk.resolution && <div className="text-xs text-muted-foreground">{tk.resolution}</div>}
                </TableCell>
                <TableCell>
                  <DateText value={tk.reportedAt} withTime />
                  {tk.reportedBy && <div className="text-xs text-muted-foreground">{tk.reportedBy.name}</div>}
                  {tk.respondBy && tk.status === 'OPEN' && (
                    <div className="text-xs">
                      {t('assets.tickets.respondBy')} <DateText value={tk.respondBy} withTime />
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <AssetBadge value={tk.status} />
                  {tk.assignedTo && <div className="text-xs text-muted-foreground">{tk.assignedTo.name}</div>}
                </TableCell>
                {engineer && (
                  <TableCell className="space-x-1 whitespace-nowrap text-right">
                    {tk.status === 'OPEN' && (
                      <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => setDialog({ kind: 'respond', ticket: tk })}>
                        {t('assets.tickets.respond')}
                      </Button>
                    )}
                    {open && (
                      <Button size="sm" className="min-h-11" disabled={busy} onClick={() => setDialog({ kind: 'resolve', ticket: tk })}>
                        {t('assets.tickets.resolve')}
                      </Button>
                    )}
                    {open && (
                      <Button size="sm" variant="ghost" className="min-h-11" disabled={busy} onClick={() => setDialog({ kind: 'cancel', ticket: tk })}>
                        {t('common.cancel')}
                      </Button>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {dialog?.kind === 'respond' && <RespondDialog ticket={dialog.ticket} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'resolve' && <ResolveDialog ticket={dialog.ticket} onClose={() => setDialog(null)} />}
      <ReasonDialog
        open={dialog?.kind === 'cancel'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t('assets.tickets.cancelTitle', { no: dialog?.ticket.ticketNo ?? '' })}
        confirmLabel={t('assets.tickets.cancelConfirm')}
        pending={busy}
        onConfirm={(reason) => {
          const id = dialog!.ticket.id;
          setDialog(null);
          void run(() => cancelAssetTicket(id, { reason }), t('assets.tickets.cancelled'));
        }}
      />
    </>
  );
}

const respondSchema = z.object({ vendorCall: z.string().trim() });

/** Engineer takes the job: optionally notes the vendor's service call number. */
function RespondDialog({ ticket, onClose }: { ticket: AssetTicket; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAssetAction();
  const form = useForm<z.input<typeof respondSchema>, unknown, z.output<typeof respondSchema>>({
    resolver: zodResolver(respondSchema),
    defaultValues: { vendorCall: '' },
  });
  const submit = form.handleSubmit(async (v) => {
    const done = await run(() => respondAssetTicket(ticket.id, v.vendorCall ? { vendorCall: v.vendorCall } : {}), t('assets.tickets.responded'));
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('assets.tickets.respondTitle', { no: ticket.ticketNo })}</DialogTitle>
          </DialogHeader>
          <p className="text-sm">
            {ticket.asset.name} · {ticket.symptom ?? t(`assets.type.${ticket.type}`)}
          </p>
          <FormField id="resp-vendor" label={t('assets.tickets.vendorCall')} hint={t('assets.tickets.vendorCallHint')}>
            <Input id="resp-vendor" className="h-11" autoFocus {...form.register('vendorCall')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('assets.tickets.respond')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const resolveSchema = z.object({
  resolution: z.string().trim().min(5, 'assets.validation.resolution'),
  doneOn: z.string().min(1, 'validation.required'),
  parts: z.string().trim(),
  certificateNo: z.string().trim(),
  checks: z.array(z.boolean()),
});

/** Close the job: what was done, parts, the checklist (PPM / calibration), certificate number for calibration. */
function ResolveDialog({ ticket, onClose }: { ticket: AssetTicket; onClose: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useAssetAction();
  const lines = ticket.checklist ?? [];
  const form = useForm<z.input<typeof resolveSchema>, unknown, z.output<typeof resolveSchema>>({
    resolver: zodResolver(resolveSchema),
    defaultValues: { resolution: '', doneOn: isoDay(new Date()), parts: '', certificateNo: '', checks: lines.map((l) => l.ok) },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () =>
        resolveAssetTicket(ticket.id, {
          resolution: v.resolution,
          doneOn: v.doneOn,
          ...(v.parts ? { parts: v.parts } : {}),
          ...(v.certificateNo ? { certificateNo: v.certificateNo } : {}),
          ...(lines.length ? { checklist: lines.map((l, k) => ({ line: l.line, ok: v.checks[k] ?? false })) } : {}),
        }),
      t('assets.tickets.resolved'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('assets.tickets.resolveTitle', { no: ticket.ticketNo })}</DialogTitle>
          </DialogHeader>
          <FormField id="res-what" label={t('assets.tickets.resolution')} error={errors.resolution}>
            <Textarea id="res-what" rows={3} autoFocus {...form.register('resolution')} />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="res-on" label={t('assets.tickets.doneOn')} error={errors.doneOn}>
              <Input id="res-on" type="date" className="h-11" {...form.register('doneOn')} />
            </FormField>
            <FormField id="res-parts" label={t('assets.tickets.parts')}>
              <Input id="res-parts" className="h-11" {...form.register('parts')} />
            </FormField>
          </div>
          {ticket.type === 'CALIBRATION' && (
            <FormField id="res-cert" label={t('assets.tickets.certificate')}>
              <Input id="res-cert" className="h-11" {...form.register('certificateNo')} />
            </FormField>
          )}
          {lines.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">{t('assets.plan.checklist')}</legend>
              {lines.map((l, k) => (
                <label key={l.line} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" {...form.register(`checks.${k}`)} />
                  {l.line}
                </label>
              ))}
            </fieldset>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('assets.tickets.resolve')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
