import { MoreHorizontal, PackageSearch } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { StockExpiryRow, StockItem } from '@/api/generated/model';
import {
  useGetStockItem,
  useListStockBalances,
  useListStockExpired,
  useListStockLedger,
  useListStockNearExpiry,
  useListStockReorder,
} from '@/api/generated/stock/stock';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { todayIST } from '@/features/opd/utils';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { BatchActionDialog, type BatchAction, type BatchRef } from './BatchDialogs';
import { ItemSearch } from './ItemSearch';
import { daysUntil, expiryText, expiryTone } from './utils';

const TABS = ['current', 'nearExpiry', 'expired', 'reorder', 'ledger'] as const;
type Tab = (typeof TABS)[number];

/**
 * /stock (spec W7): what is on the shelf and what needs action: current stock by item and batch, near expiry with
 * its value, expired stock to write off or return, the reorder list, and every movement of an item (the ledger).
 * The tab and the ledger's item live in the URL, so a link opens the same view.
 */
export function StockPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get('tab') ?? '')
    ? (params.get('tab') as Tab)
    : 'current';
  const [action, setAction] = useState<{ batch: BatchRef; action: BatchAction } | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader title={t('stock.page.title')} description={t('stock.page.description')} />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList className="flex-wrap">
          {TABS.map((k) => (
            <TabsTrigger key={k} value={k} className="min-h-10">
              {t(`stock.page.tabs.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="current" className="pt-3">
          <CurrentStock onAction={(batch, a) => setAction({ batch, action: a })} />
        </TabsContent>
        <TabsContent value="nearExpiry" className="pt-3">
          <NearExpiry onAction={(batch, a) => setAction({ batch, action: a })} />
        </TabsContent>
        <TabsContent value="expired" className="pt-3">
          <Expired onAction={(batch, a) => setAction({ batch, action: a })} />
        </TabsContent>
        <TabsContent value="reorder" className="pt-3">
          <Reorder />
        </TabsContent>
        <TabsContent value="ledger" className="pt-3">
          <Ledger />
        </TabsContent>
      </Tabs>
      <BatchActionDialog
        batch={action?.batch ?? null}
        action={action?.action ?? null}
        onClose={() => setAction(null)}
      />
    </div>
  );
}

type OnAction = (batch: BatchRef, action: BatchAction) => void;

/** Adjust / return / write off one batch (stock.adjust), and its ledger. */
function BatchMenu({
  batch,
  itemId,
  expired,
  onAction,
}: {
  batch: BatchRef;
  itemId: string;
  expired: boolean;
  onAction: OnAction;
}) {
  const { t } = useTranslation();
  const canAdjust = usePermission('stock.adjust');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={t('stock.batch.actionsFor', { batch: batch.batchNo })}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild className="min-h-11">
          <Link to={`/stock?tab=ledger&itemId=${itemId}`}>{t('stock.batch.ledger')}</Link>
        </DropdownMenuItem>
        {canAdjust && batch.qty > 0 && (
          <>
            <DropdownMenuItem className="min-h-11" onSelect={() => onAction(batch, 'return')}>
              {t('stock.batch.returnTitle')}
            </DropdownMenuItem>
            {expired ? (
              <DropdownMenuItem
                className="min-h-11"
                variant="destructive"
                onSelect={() => onAction(batch, 'writeOff')}
              >
                {t('stock.batch.writeOffTitle')}
              </DropdownMenuItem>
            ) : null}
          </>
        )}
        {canAdjust && (
          <DropdownMenuItem className="min-h-11" onSelect={() => onAction(batch, 'adjust')}>
            {t('stock.batch.adjustTitle')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ExpiryBadge({ expiry, daysLeft }: { expiry: string; daysLeft: number }) {
  const { t } = useTranslation();
  const tone = expiryTone(daysLeft);
  return tone === 'neutral' ? (
    <span>{expiryText(expiry)}</span>
  ) : (
    <StatusBadge tone={tone}>
      {expiryText(expiry)} ·{' '}
      {daysLeft < 0 ? t('stock.expiry.expired') : t('stock.expiry.daysLeft', { count: daysLeft })}
    </StatusBadge>
  );
}

function Loading({
  q,
}: {
  q: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
}) {
  if (q.isLoading) return <Skeleton className="h-48 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return null;
}

function CurrentStock({ onAction }: { onAction: OnAction }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const search = useDeferredValue(text.trim());
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const stock = useListStockBalances(
    { page: 1, pageSize: 100, includeEmpty: includeEmpty ? 'true' : 'false', ...(search ? { search } : {}) },
    { query: { placeholderData: (prev) => prev } },
  );
  const today = todayIST();
  const items = stock.data?.items ?? [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field className="max-w-sm">
          <FieldLabel htmlFor="stock-search">{t('common.search')}</FieldLabel>
          <Input
            id="stock-search"
            type="search"
            autoFocus
            className="h-11"
            placeholder={t('stock.items.search')}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={includeEmpty}
            onChange={(e) => setIncludeEmpty(e.target.checked)}
          />
          {t('stock.page.includeEmpty')}
        </label>
      </div>
      <Loading q={stock} />
      {stock.data && items.length === 0 && (
        <EmptyState icon={PackageSearch} title={t('stock.page.noStock')} />
      )}
      {items.length > 0 && (
        <Table aria-label={t('stock.page.tabs.current')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('stock.grn.item')}</TableHead>
              <TableHead>{t('stock.grn.cols.batchNo')}</TableHead>
              <TableHead>{t('stock.grn.cols.expiry')}</TableHead>
              <TableHead className="text-right">{t('stock.grn.cols.mrp')}</TableHead>
              <TableHead className="text-right">{t('stock.page.qty')}</TableHead>
              <TableHead className="text-right">{t('stock.page.value')}</TableHead>
              <TableHead>
                <span className="sr-only">{t('common.actions')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.flatMap((s) => [
              <TableRow key={s.item.id} className="bg-muted/40 font-medium">
                <TableCell colSpan={4}>
                  {s.item.name} <span className="font-mono text-xs text-muted-foreground">{s.item.code}</span>
                  {s.item.schedule !== 'NONE' && (
                    <span className="ml-2 text-xs text-pharmacy">{s.item.schedule}</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {s.qty} {s.item.unit}
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={s.value} />
                </TableCell>
                <TableCell />
              </TableRow>,
              ...s.batches.map((b) => {
                const left = daysUntil(b.expiry, today);
                return (
                  <TableRow key={b.batchId}>
                    <TableCell />
                    <TableCell className="font-mono">{b.batchNo}</TableCell>
                    <TableCell>
                      <ExpiryBadge expiry={b.expiry} daysLeft={left} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Money paise={b.mrp} />
                    </TableCell>
                    <TableCell className="text-right">{b.qty}</TableCell>
                    <TableCell />
                    <TableCell className="text-right">
                      <BatchMenu
                        itemId={s.item.id}
                        expired={left < 0}
                        batch={{ ...b, itemName: s.item.name }}
                        onAction={onAction}
                      />
                    </TableCell>
                  </TableRow>
                );
              }),
            ])}
          </TableBody>
        </Table>
      )}
      {stock.data && stock.data.total > items.length && (
        <p className="text-sm text-muted-foreground">
          {t('stock.page.more', { shown: items.length, total: stock.data.total })}
        </p>
      )}
    </div>
  );
}

function ExpiryTable({
  rows,
  onAction,
  label,
}: {
  rows: StockExpiryRow[];
  onAction: OnAction;
  label: string;
}) {
  const { t } = useTranslation();
  // a sum of whole paise from the API (no rounding involved): what this stock cost
  const value = rows.reduce((sum, r) => sum + r.value, 0);
  return (
    <div className="space-y-2">
      <p className="text-base">
        {t('stock.page.valueAtRisk')}: <Money paise={value} className="font-semibold" />
      </p>
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('stock.grn.item')}</TableHead>
            <TableHead>{t('stock.grn.cols.batchNo')}</TableHead>
            <TableHead>{t('stock.grn.cols.expiry')}</TableHead>
            <TableHead className="text-right">{t('stock.page.qty')}</TableHead>
            <TableHead className="text-right">{t('stock.page.value')}</TableHead>
            <TableHead>
              <span className="sr-only">{t('common.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.batchId}>
              <TableCell>
                {r.item.name} <span className="font-mono text-xs text-muted-foreground">{r.item.code}</span>
              </TableCell>
              <TableCell className="font-mono">{r.batchNo}</TableCell>
              <TableCell>
                <ExpiryBadge expiry={r.expiry} daysLeft={r.daysLeft} />
              </TableCell>
              <TableCell className="text-right">{r.qty}</TableCell>
              <TableCell className="text-right">
                <Money paise={r.value} />
              </TableCell>
              <TableCell className="text-right">
                <BatchMenu
                  itemId={r.item.id}
                  expired={r.daysLeft < 0}
                  batch={{ ...r, itemName: r.item.name }}
                  onAction={onAction}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function NearExpiry({ onAction }: { onAction: OnAction }) {
  const { t } = useTranslation();
  const [days, setDays] = useState('90');
  const q = useListStockNearExpiry({ days: Number(days) });
  return (
    <div className="space-y-3">
      <Field className="max-w-48">
        <FieldLabel htmlFor="near-days">{t('stock.page.within')}</FieldLabel>
        <NativeSelect
          id="near-days"
          value={days}
          options={['30', '60', '90'].map((d) => [d, t('stock.page.days', { count: Number(d) })])}
          onChange={(e) => setDays(e.target.value)}
        />
      </Field>
      <Loading q={q} />
      {q.data &&
        (q.data.items.length === 0 ? (
          <EmptyState title={t('stock.page.noNearExpiry')} />
        ) : (
          <ExpiryTable rows={q.data.items} onAction={onAction} label={t('stock.page.tabs.nearExpiry')} />
        ))}
    </div>
  );
}

function Expired({ onAction }: { onAction: OnAction }) {
  const { t } = useTranslation();
  const q = useListStockExpired();
  return (
    <div className="space-y-3">
      <Loading q={q} />
      {q.data &&
        (q.data.items.length === 0 ? (
          <EmptyState title={t('stock.page.noExpired')} />
        ) : (
          <ExpiryTable rows={q.data.items} onAction={onAction} label={t('stock.page.tabs.expired')} />
        ))}
    </div>
  );
}

function Reorder() {
  const { t } = useTranslation();
  const q = useListStockReorder();
  return (
    <div className="space-y-3">
      <Loading q={q} />
      {q.data &&
        (q.data.items.length === 0 ? (
          <EmptyState title={t('stock.page.noReorder')} />
        ) : (
          <Table aria-label={t('stock.page.tabs.reorder')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('stock.grn.item')}</TableHead>
                <TableHead className="text-right">{t('stock.items.reorderLevel')}</TableHead>
                <TableHead className="text-right">{t('stock.page.sellable')}</TableHead>
                <TableHead className="text-right">{t('stock.page.shortBy')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.items.map((r) => (
                <TableRow key={r.item.id}>
                  <TableCell>
                    {r.item.name}{' '}
                    <span className="font-mono text-xs text-muted-foreground">{r.item.code}</span>
                  </TableCell>
                  <TableCell className="text-right">{r.reorderLevel}</TableCell>
                  <TableCell className="text-right">{r.qty}</TableCell>
                  <TableCell className="text-right font-semibold text-destructive">
                    {r.shortBy} {r.item.unit}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ))}
    </div>
  );
}

function Ledger() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const itemId = params.get('itemId');
  const item = useGetStockItem(itemId ?? '', { query: { enabled: !!itemId } });
  const ledger = useListStockLedger(
    { itemId: itemId ?? undefined, limit: 200 },
    { query: { enabled: !!itemId } },
  );
  const choose = (picked: StockItem) => setParams({ tab: 'ledger', itemId: picked.id }, { replace: true });
  return (
    <div className="space-y-3">
      <div className="max-w-md">
        <ItemSearch label={t('stock.page.ledgerItem')} onPick={choose} autoFocus={!itemId} />
      </div>
      {!itemId ? (
        <p className="text-muted-foreground">{t('stock.page.chooseItem')}</p>
      ) : (
        <>
          {item.data && <h2 className="text-lg font-semibold">{item.data.name}</h2>}
          <Loading q={ledger} />
          {ledger.data &&
            (ledger.data.items.length === 0 ? (
              <EmptyState title={t('stock.page.noMovements')} />
            ) : (
              <Table aria-label={t('stock.page.tabs.ledger')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('stock.page.when')}</TableHead>
                    <TableHead>{t('stock.grn.cols.batchNo')}</TableHead>
                    <TableHead>{t('stock.page.movement')}</TableHead>
                    <TableHead className="text-right">{t('stock.page.qty')}</TableHead>
                    <TableHead className="text-right">{t('stock.page.balance')}</TableHead>
                    <TableHead>{t('stock.page.note')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ledger.data.items.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(e.at)}</TableCell>
                      <TableCell className="font-mono">{e.batchNo}</TableCell>
                      <TableCell>{t(`stock.ledgerType.${e.type}`)}</TableCell>
                      <TableCell
                        className={e.qty < 0 ? 'text-right text-destructive' : 'text-right text-emerald-700'}
                      >
                        {e.qty > 0 ? `+${e.qty}` : e.qty}
                      </TableCell>
                      <TableCell className="text-right">{e.balanceAfter}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{e.note}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ))}
        </>
      )}
    </div>
  );
}
