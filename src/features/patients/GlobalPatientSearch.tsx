import { Search } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { usePermission } from '@/auth/usePermission';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';
import { ageSex, patientPath, relativeLine } from './display';
import { usePatientSearch } from './usePatientSearch';

/**
 * The patient search in the top bar (every page). ↑ / ↓ move through the results, Enter opens the highlighted
 * patient (or the full search page when none is highlighted), Esc closes, F3 jumps here from anywhere.
 * A barcode scanner types the UHID and presses Enter, which works the same way.
 */
export function GlobalPatientSearch() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const canView = usePermission('patient.view');
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const { q, enabled, query, items } = usePatientSearch(canView ? text : '');
  const shown = items.slice(0, 8);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the search page has its own big box for F3
      if (e.key === 'F3' && location.pathname !== '/registration') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [location.pathname]);

  // the search page has its own big box: one search box per screen
  if (!canView || location.pathname === '/registration') return <div className="mx-auto" />;

  const go = (to: string) => {
    setOpen(false);
    setText('');
    setActive(-1);
    inputRef.current?.blur();
    void navigate(to);
  };
  const choose = (index: number) => {
    const p = shown[index];
    if (p) go(patientPath(p.mergedInto?.id ?? p.id));
  };

  return (
    <form
      role="search"
      className="relative mx-auto w-full max-w-md px-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (active >= 0) choose(active);
        else if (shown.length === 1) choose(0);
        else if (text.trim().length >= 2) go(`/registration?q=${encodeURIComponent(text.trim())}`);
      }}
    >
      <InputGroup className="h-11">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          ref={inputRef}
          type="search"
          role="combobox"
          autoComplete="off"
          aria-label={t('shell.search')}
          placeholder={t('shell.search')}
          aria-expanded={open && enabled}
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(i + 1, shown.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, -1));
            } else if (e.key === 'Escape') {
              setOpen(false);
              setActive(-1);
            }
          }}
        />
      </InputGroup>
      {open && enabled && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('patients.search.results')}
          className="absolute inset-x-2 top-12 z-50 max-h-96 overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
        >
          {query.isLoading ? (
            <li className="p-3 text-sm text-muted-foreground">{t('common.loading')}</li>
          ) : shown.length === 0 ? (
            <li className="p-3 text-sm text-muted-foreground">{t('patients.search.noResults', { q })}</li>
          ) : (
            shown.map((p, i) => (
              <li
                key={p.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={cn('cursor-pointer rounded-sm px-3 py-2 text-sm', i === active && 'bg-accent')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                onMouseEnter={() => setActive(i)}
              >
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{p.fullName}</span>
                  <span className="font-mono text-xs text-muted-foreground">{p.uhid}</span>
                </div>
                <div className="text-muted-foreground">
                  {ageSex(t, p)} · {p.mobileMasked}
                  {relativeLine(t, p) ? ` · ${relativeLine(t, p)}` : ''}
                </div>
              </li>
            ))
          )}
        </ul>
      )}
    </form>
  );
}
