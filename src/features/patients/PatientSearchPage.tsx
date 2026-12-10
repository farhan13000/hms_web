import type { ColumnDef, PaginationState } from '@tanstack/react-table';
import { Search, UserPlus, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { PatientSummary } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DataTable } from '@/components/hms/DataTable';
import { EmptyState } from '@/components/hms/EmptyState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { ageSex, patientPath, relativeLine } from './display';
import { usePatientSearch } from './usePatientSearch';

/**
 * /registration, the front-office home (spec W1): one search box for UHID, mobile or name; results that tell
 * same-name patients apart; "New registration" (F2) only after a search, pre-filled with the search text (BR-02).
 */
export function PatientSearchPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
  const inputRef = useRef<HTMLInputElement>(null);
  const { q, enabled, query, items } = usePatientSearch(text);
  const searched = enabled && query.isFetched;

  // Keep the search in the URL so Back returns to the same results.
  useEffect(() => {
    setParams(q ? { q } : {}, { replace: true });
  }, [q, setParams]);

  // F2 = new registration (after a search), F3 = back to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2' && searched) {
        e.preventDefault();
        void navigate(`/registration/new?q=${encodeURIComponent(q)}`);
      } else if (e.key === 'F3') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, q, searched]);

  const labels = useMemo(
    () => ({
      uhid: t('patients.fields.uhid'),
      name: t('patients.search.name'),
      ageSex: t('patients.search.ageSex'),
      mobile: t('patients.fields.mobile'),
      status: t('patients.search.status'),
    }),
    [t],
  );
  const columns = useMemo<ColumnDef<PatientSummary>[]>(
    () => [
      {
        id: 'uhid',
        header: labels.uhid,
        enableHiding: false,
        cell: ({ row }) => <span className="font-mono text-sm">{row.original.uhid}</span>,
      },
      {
        id: 'name',
        header: labels.name,
        enableHiding: false,
        cell: ({ row }) => {
          const p = row.original;
          const target = p.mergedInto ? p.mergedInto.id : p.id;
          return (
            <div>
              <Link to={patientPath(target)} className="font-medium underline-offset-2 hover:underline">
                {p.fullName}
              </Link>
              {relativeLine(t, p) && <p className="text-sm text-muted-foreground">{relativeLine(t, p)}</p>}
            </div>
          );
        },
      },
      { id: 'ageSex', header: labels.ageSex, cell: ({ row }) => ageSex(t, row.original) },
      {
        id: 'mobile',
        header: labels.mobile,
        cell: ({ row }) => <span className="font-mono">{row.original.mobileMasked}</span>,
      },
      {
        id: 'status',
        header: labels.status,
        cell: ({ row }) => {
          const p = row.original;
          if (p.mergedInto)
            return (
              <StatusBadge tone="neutral">
                {t('patients.search.mergedInto', { uhid: p.mergedInto.uhid })}
              </StatusBadge>
            );
          if (!p.profileComplete)
            return <StatusBadge tone="warning">{t('patients.banner.incomplete')}</StatusBadge>;
          return <StatusBadge tone="success">{t('patients.search.active')}</StatusBadge>;
        },
      },
    ],
    [labels, t],
  );

  const page = items.slice(
    pagination.pageIndex * pagination.pageSize,
    (pagination.pageIndex + 1) * pagination.pageSize,
  );
  const newHref = `/registration/new?q=${encodeURIComponent(q)}`;

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('patients.search.title')}
        description={t('patients.search.description')}
        actions={
          <Can permission="patient.create">
            {searched ? (
              <Button asChild className="min-h-11">
                <Link to={newHref}>
                  <UserPlus aria-hidden />
                  {t('patients.search.new')}
                  <kbd className="ml-1 rounded bg-primary-foreground/20 px-1 text-xs">F2</kbd>
                </Link>
              </Button>
            ) : (
              <Button className="min-h-11" disabled title={t('patients.search.searchFirst')}>
                <UserPlus aria-hidden />
                {t('patients.search.new')}
              </Button>
            )}
          </Can>
        }
      />
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (items.length === 1) void navigate(patientPath(items[0]!.mergedInto?.id ?? items[0]!.id));
        }}
      >
        <InputGroup className="h-14 max-w-2xl">
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            type="search"
            autoFocus
            autoComplete="off"
            className="text-lg"
            aria-label={t('patients.search.label')}
            placeholder={t('patients.search.placeholder')}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
          />
        </InputGroup>
        <p className="mt-1 text-sm text-muted-foreground">{t('patients.search.hint')}</p>
      </form>

      {enabled ? (
        <DataTable
          columns={columns}
          columnLabels={labels}
          data={page}
          total={items.length}
          pagination={pagination}
          onPaginationChange={setPagination}
          isLoading={query.isLoading}
          error={query.error}
          onRetry={() => void query.refetch()}
          getRowId={(p) => p.id}
          empty={
            <EmptyState
              icon={Users}
              title={t('patients.search.noResults', { q })}
              description={t('patients.search.noResultsHint')}
            />
          }
        />
      ) : (
        <EmptyState
          icon={Search}
          title={t('patients.search.start')}
          description={t('patients.search.startHint')}
        />
      )}
    </div>
  );
}
