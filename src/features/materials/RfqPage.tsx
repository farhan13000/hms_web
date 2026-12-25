import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import {
  awardRfq,
  evaluateRfqQuote,
  openRfq,
  submitRfqQuote,
  useGetRfq,
  useGetRfqComparative,
} from '@/api/generated/materials/materials';
import type { Rfq } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { bpToPercentText, parsePercentToBp, parseRupees } from '@/lib/rupees';
import { MaterialsTabs, NativeSelect, Status } from './shared';
import { useMatAction } from './useMatAction';

/** /procurement/rfqs/:id: enter quotes while sealed, open after closing, check technical, compare and award. */
export function RfqPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetRfq(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const rfq = q.data;
  return (
    <div>
      <PageHeader
        title={t('materials.rfq.titleOne', { no: rfq.rfqNo })}
        description={rfq.title}
        actions={<Status value={rfq.status} />}
      />
      <MaterialsTabs />
      <dl className="mb-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">{t('materials.rfq.closes')}</dt>
          <dd>
            <DateText value={rfq.closesAt} withTime />
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.rfq.quotes')}</dt>
          <dd>
            {rfq.quotesReceived} / {rfq.vendors.length}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t('materials.rfq.awardedTo')}</dt>
          <dd>{rfq.awardedVendor?.name ?? '—'}</dd>
        </div>
      </dl>
      <Table className="mb-6">
        <TableHeader>
          <TableRow>
            <TableHead>{t('materials.common.item')}</TableHead>
            <TableHead className="text-right">{t('materials.common.qty')}</TableHead>
            <TableHead>{t('materials.rfq.spec')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rfq.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.item.name}</TableCell>
              <TableCell className="text-right">
                {l.qty} {l.item.unit}
              </TableCell>
              <TableCell>{l.spec ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {rfq.status === 'OPEN' && <SealedStage rfq={rfq} />}
      {(rfq.status === 'OPENED' || rfq.status === 'AWARDED') && <OpenedStage rfq={rfq} />}
      {rfq.status === 'AWARDED' && rfq.awardedVendor && (
        <div className="mt-4 rounded-md border p-4">
          <p className="mb-2 text-sm">
            {t('materials.rfq.awardedText', { name: rfq.awardedVendor.name })}
            {rfq.deviationReason && ` · ${t('materials.rfq.deviation')}: ${rfq.deviationReason}`}
          </p>
          <Can permission="procurement.po.create">
            <Button asChild className="min-h-11">
              <Link to={`/procurement/pos/new?rfqId=${rfq.id}`}>{t('materials.pr.makePo')}</Link>
            </Button>
          </Can>
        </div>
      )}
    </div>
  );
}

/** Before opening: quotes are sealed. Staff key in each vendor's quote; after the closing time they open the bids. */
function SealedStage({ rfq }: { rfq: Rfq }) {
  const { t } = useTranslation();
  const { busy, run } = useMatAction();
  // the clock is read once when the page opens; reopening the page after the closing time shows the Open button
  const [now] = useState(() => Date.now());
  const closed = new Date(rfq.closesAt).getTime() <= now;
  return (
    <section className="space-y-4">
      <p role="note" className="rounded-md bg-muted p-3 text-sm">
        {closed ? t('materials.rfq.readyToOpen') : t('materials.rfq.sealedText')}
      </p>
      <Can permission="procurement.rfq.manage">
        {!closed && <QuoteForm rfq={rfq} />}
        {closed && (
          <Button className="min-h-11" disabled={busy} onClick={() => void run(() => openRfq(rfq.id), t('materials.rfq.opened'))}>
            {t('materials.rfq.open')}
          </Button>
        )}
      </Can>
    </section>
  );
}

const quoteSchema = z.object({
  vendorId: z.string().min(1, 'materials.validation.vendor'),
  lines: z.array(
    z.object({
      rate: z
        .string()
        .trim()
        .refine((s) => (parseRupees(s) ?? 0) > 0, 'materials.validation.amount'),
      gst: z
        .string()
        .trim()
        .refine((s) => parsePercentToBp(s) !== null, 'materials.validation.percent'),
      leadDays: z.string().trim().regex(/^\d{0,3}$/, 'materials.validation.whole'),
    }),
  ),
});
type QuoteValues = z.input<typeof quoteSchema>;

/** One vendor's sealed quote, typed in from the vendor's letter or e-mail. A second entry for a vendor replaces it. */
function QuoteForm({ rfq }: { rfq: Rfq }) {
  const { t } = useTranslation();
  const { busy, run } = useMatAction();
  const blank = rfq.lines.map(() => ({ rate: '', gst: '12', leadDays: '' }));
  const form = useForm<QuoteValues, unknown, z.output<typeof quoteSchema>>({
    resolver: zodResolver(quoteSchema),
    defaultValues: { vendorId: '', lines: blank },
  });
  const { errors } = form.formState;
  const wVendorId = useWatch({ control: form.control, name: 'vendorId' });
  const submit = form.handleSubmit(async (v) => {
    const done = await run(
      () =>
        submitRfqQuote(rfq.id, {
          vendorId: v.vendorId,
          lines: rfq.lines.map((l, k) => ({
            rfqLineId: l.id,
            rate: parseRupees(v.lines[k]!.rate)!,
            gstRateBp: parsePercentToBp(v.lines[k]!.gst)!,
            ...(v.lines[k]!.leadDays ? { leadDays: Number(v.lines[k]!.leadDays) } : {}),
          })),
        }),
      t('materials.rfq.quoteSaved'),
    );
    if (done) form.reset({ vendorId: '', lines: blank });
  });
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3 rounded-md border p-4">
      <h2 className="font-semibold">{t('materials.rfq.enterQuote')}</h2>
      <NativeSelect id="quote-vendor" label={t('materials.po.vendor')} className="w-72" value={wVendorId} onChange={(v) => form.setValue('vendorId', v, { shouldValidate: true })}>
        <option value="">{t('materials.common.chooseVendor')}</option>
        {rfq.vendors.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </NativeSelect>
      {errors.vendorId && (
        <p role="alert" className="text-sm text-destructive">
          {t(errors.vendorId.message ?? '')}
        </p>
      )}
      {rfq.lines.map((l, k) => (
        <div key={l.id} className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_6rem_6rem]">
          <span className="pb-3 text-sm">
            {l.item.name} × {l.qty}
          </span>
          <RupeeInput aria-label={t('materials.po.rateOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.rate} {...form.register(`lines.${k}.rate`)} />
          <Input aria-label={t('materials.rfq.gstOf', { name: l.item.name })} aria-invalid={!!errors.lines?.[k]?.gst} className="h-11" inputMode="decimal" {...form.register(`lines.${k}.gst`)} />
          <Input aria-label={t('materials.rfq.leadOf', { name: l.item.name })} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.leadDays`)} />
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{t('materials.rfq.quoteHint')}</p>
      <Button type="submit" className="min-h-11" disabled={busy}>
        {t('materials.rfq.saveQuote')}
      </Button>
    </form>
  );
}

/** After opening: technical PASS / FAIL per quote, then the comparative with L1 and the award. */
function OpenedStage({ rfq }: { rfq: Rfq }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const { busy, run } = useMatAction();
  const cmp = useGetRfqComparative(rfq.id);
  const [awardTo, setAwardTo] = useState<string | null>(null);
  const canManage = has('procurement.rfq.manage') && rfq.status === 'OPENED';
  const l1 = cmp.data?.l1VendorId ?? null;
  const award = (vendorId: string) => {
    if (vendorId === l1) void run(() => awardRfq(rfq.id, { vendorId }), t('materials.rfq.awarded'));
    else setAwardTo(vendorId);
  };
  return (
    <section className="space-y-6">
      <div>
        <h2 className="mb-2 font-semibold">{t('materials.rfq.quotesTitle')}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.po.vendor')}</TableHead>
              <TableHead className="text-right">{t('materials.po.total')}</TableHead>
              <TableHead>{t('materials.rfq.technical')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {(rfq.quotes ?? []).map((qt) => (
              <TableRow key={qt.id}>
                <TableCell>{qt.vendor.name}</TableCell>
                <TableCell className="text-right">
                  <Money paise={qt.total} />
                </TableCell>
                <TableCell>
                  <StatusBadge tone={qt.technical === 'PASS' ? 'success' : qt.technical === 'FAIL' ? 'danger' : 'neutral'}>
                    {t(`materials.technical.${qt.technical}`)}
                  </StatusBadge>
                  {qt.technicalNote && <span className="ml-2 text-xs text-muted-foreground">{qt.technicalNote}</span>}
                </TableCell>
                <TableCell className="space-x-1 text-right">
                  {canManage && (
                    <>
                      <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => evaluateRfqQuote(rfq.id, qt.id, { technical: 'PASS' }), t('materials.rfq.evaluated'))}>
                        {t('materials.rfq.pass')}
                      </Button>
                      <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => evaluateRfqQuote(rfq.id, qt.id, { technical: 'FAIL' }), t('materials.rfq.evaluated'))}>
                        {t('materials.rfq.fail')}
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div>
        <h2 className="mb-2 font-semibold">{t('materials.rfq.comparative')}</h2>
        {cmp.isLoading && <Skeleton className="h-32 w-full" />}
        {cmp.error && <ErrorState error={cmp.error} onRetry={() => void cmp.refetch()} />}
        {cmp.data && (
          <>
            {!cmp.data.enoughQuotes && (
              <p role="note" className="mb-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                {t('materials.rfq.fewQuotes', { min: cmp.data.minQuotes })}
              </p>
            )}
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('materials.common.item')}</TableHead>
                    <TableHead className="text-right">{t('materials.rfq.lastRate')}</TableHead>
                    {cmp.data.vendors.map((v) => (
                      <TableHead key={v.vendor.id} className="text-right">
                        {v.vendor.name}
                        {v.rank !== null && <span className="ml-1 text-xs">(L{v.rank})</span>}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cmp.data.lines.map((l) => (
                    <TableRow key={l.rfqLineId}>
                      <TableCell>
                        {l.item.name} × {l.qty}
                      </TableCell>
                      <TableCell className="text-right">{l.lastPurchaseRate !== null ? <Money paise={l.lastPurchaseRate} /> : '—'}</TableCell>
                      {cmp.data.vendors.map((v) => {
                        const quote = l.quotes.find((x) => x.vendorId === v.vendor.id);
                        return (
                          <TableCell key={v.vendor.id} className="text-right">
                            {quote ? (
                              <>
                                <Money paise={quote.rate} /> <span className="text-xs text-muted-foreground">+{bpToPercentText(quote.gstRateBp)}%</span>
                                {quote.overCap && <span className="ml-1 text-xs font-semibold text-red-700">{t('materials.rfq.overCap')}</span>}
                              </>
                            ) : (
                              '—'
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell className="font-semibold">{t('materials.po.total')}</TableCell>
                    <TableCell />
                    {cmp.data.vendors.map((v) => (
                      <TableCell key={v.vendor.id} className="text-right font-semibold">
                        <Money paise={v.total} />
                        {canManage && v.technical === 'PASS' && (
                          <div className="mt-1">
                            <Button size="sm" className="min-h-11" variant={v.vendor.id === l1 ? 'default' : 'outline'} disabled={busy} onClick={() => award(v.vendor.id)}>
                              {t('materials.rfq.award')}
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
      <ReasonDialog
        open={awardTo !== null}
        onOpenChange={(o) => !o && setAwardTo(null)}
        title={t('materials.rfq.notL1Title')}
        confirmLabel={t('materials.rfq.award')}
        pending={busy}
        onConfirm={(reason) => {
          const vendorId = awardTo!;
          setAwardTo(null);
          void run(() => awardRfq(rfq.id, { vendorId, reason }), t('materials.rfq.awarded'));
        }}
      />
    </section>
  );
}
