import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3, Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ErrorState } from './ErrorState';

const PAGE_SIZES = [10, 20, 50] as const;

export type DataTableProps<T> = {
  columns: ColumnDef<T>[];
  /** Translated column names for the column toggle menu, by column id. */
  columnLabels: Record<string, string>;
  data: T[] | undefined;
  /** Rows on the server for the current search / filters (for "page x of y"). */
  total: number;
  pagination: PaginationState;
  onPaginationChange: (next: PaginationState) => void;
  /** Server sorting: leave out to make headers plain text. */
  sorting?: SortingState;
  onSortingChange?: (next: SortingState) => void;
  /** Server search box, debounced 300 ms. Leave out to hide the box. */
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Extra controls next to the search box (filters). */
  toolbar?: ReactNode;
  isLoading: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty: ReactNode;
  getRowId: (row: T) => string;
};

/**
 * One table for every list screen. Paging, sorting and search happen on the server: the table only shows the
 * current page and reports changes upward (the page keeps them in its state and passes them to the API hook).
 */
export function DataTable<T>(props: DataTableProps<T>) {
  const { t } = useTranslation();
  const { pagination, onPaginationChange, sorting, onSortingChange, total } = props;
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const pageCount = Math.max(1, Math.ceil(total / pagination.pageSize));

  // TanStack Table (in the stack) hands out new functions on every render, which React's compiler cannot
  // memoise; the plugin flags it by name. This is the app's only useReactTable() call. The developer approved
  // this single-line suppression (W02, 06-12-2026); the rule stays on everywhere else.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: props.data ?? [],
    columns: props.columns,
    getRowId: props.getRowId,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    enableSorting: !!onSortingChange,
    pageCount,
    state: { pagination, sorting: sorting ?? [], columnVisibility },
    onPaginationChange: (u) => onPaginationChange(typeof u === 'function' ? u(pagination) : u),
    onSortingChange: (u) => onSortingChange?.(typeof u === 'function' ? u(sorting ?? []) : u),
    onColumnVisibilityChange: setColumnVisibility,
  });

  const visibleColumns = table.getVisibleLeafColumns().length;
  const rows = table.getRowModel().rows;

  return (
    <div className="rounded-lg border bg-background">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        {props.onSearchChange && (
          <SearchBox
            value={props.search ?? ''}
            onChange={props.onSearchChange}
            placeholder={props.searchPlaceholder ?? t('common.search')}
          />
        )}
        {props.toolbar}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="ml-auto min-h-11">
              <Columns3 aria-hidden />
              {t('table.columns')}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t('table.showColumns')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {table
              .getAllLeafColumns()
              .filter((c) => c.getCanHide())
              .map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.id}
                  checked={c.getIsVisible()}
                  onCheckedChange={(v) => c.toggleVisibility(!!v)}
                  onSelect={(e) => e.preventDefault()}
                >
                  {props.columnLabels[c.id] ?? c.id}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                const content = header.isPlaceholder
                  ? null
                  : flexRender(header.column.columnDef.header, header.getContext());
                return (
                  <TableHead
                    key={header.id}
                    aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                  >
                    {header.column.getCanSort() ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-2"
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {content}
                        {sorted === 'asc' ? <ArrowUp /> : sorted === 'desc' ? <ArrowDown /> : <ArrowUpDown />}
                      </Button>
                    ) : (
                      content
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {props.isLoading ? (
            Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} aria-hidden>
                {Array.from({ length: visibleColumns }, (_, j) => (
                  <TableCell key={j}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : props.error ? (
            <TableRow>
              <TableCell colSpan={visibleColumns}>
                <ErrorState error={props.error} onRetry={props.onRetry} />
              </TableCell>
            </TableRow>
          ) : rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={visibleColumns}>{props.empty}</TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t p-3 text-sm">
        <span className="text-muted-foreground">{t('table.total', { count: total })}</span>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">{t('table.rowsPerPage')}</span>
            <Select
              value={String(pagination.pageSize)}
              onValueChange={(v) => onPaginationChange({ pageIndex: 0, pageSize: Number(v) })}
            >
              <SelectTrigger className="min-h-11 w-20" aria-label={t('table.rowsPerPage')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <span aria-live="polite">
            {t('table.page', { page: pagination.pageIndex + 1, pages: pageCount })}
          </span>
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={t('table.previous')}
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-lg"
            aria-label={t('table.next')}
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Keeps typing local and tells the page 300 ms after the last key, so the API is not called per keystroke. */
function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const [text, setText] = useState(value);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => latest.current(text), 300);
    return () => clearTimeout(timer);
  }, [text, value]);

  return (
    <InputGroup className="h-11 w-full max-w-sm">
      <InputGroupAddon>
        <Search aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        autoFocus
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </InputGroup>
  );
}
