import { Pill, Search } from 'lucide-react';
import { useDeferredValue, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchEmrDrugs } from '@/api/generated/emr/emr';
import type { EmrDrugListItemsItem } from '@/api/generated/model';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';

/**
 * Find a drug in the pharmacy item master by brand or generic name. The last choice in the list is always
 * "use as a generic name", so a drug the pharmacy does not stock can still be prescribed. Arrow keys move,
 * Enter takes the highlighted choice, Escape clears.
 */
export function DrugSearch({
  onPick,
  onGeneric,
  ref,
  disabled,
}: {
  onPick: (drug: EmrDrugListItemsItem) => void;
  onGeneric: (name: string) => void;
  ref?: Ref<HTMLInputElement>;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const search = useDeferredValue(text.trim());
  const enabled = search.length >= 2;
  const list = useSearchEmrDrugs(
    { search, limit: 8 },
    { query: { enabled, staleTime: 30_000, placeholderData: (prev) => prev } },
  );
  const drugs = enabled ? (list.data?.items ?? []) : [];
  // the free-text choice comes last, so Enter on a known drug name still picks the stocked drug
  const count = drugs.length + (enabled ? 1 : 0);
  const reset = () => {
    setText('');
    setActive(0);
  };
  const choose = (i: number) => {
    const drug = drugs[i];
    if (drug) onPick(drug);
    else if (search) onGeneric(search);
    reset();
  };
  return (
    <div className="relative">
      <InputGroup className="h-11">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          ref={ref}
          type="search"
          autoComplete="off"
          disabled={disabled}
          aria-label={t('emr.rx.search')}
          placeholder={t('emr.rx.searchPlaceholder')}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, count - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
              e.preventDefault();
              e.stopPropagation();
              // wait for the list of what was typed, so a fast Enter never picks the previous word's drug
              if (enabled && search === text.trim() && !list.isFetching) choose(active);
            } else if (e.key === 'Escape') {
              reset();
            }
          }}
        />
      </InputGroup>
      {enabled && (
        <ul
          aria-label={t('emr.rx.results')}
          className="absolute z-20 mt-1 w-full min-w-80 divide-y rounded-md border bg-popover shadow-md"
        >
          {drugs.map((d, i) => (
            <li key={d.id}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={cn(
                  'flex min-h-11 w-full flex-wrap items-baseline gap-x-2 px-3 py-2 text-left hover:bg-muted',
                  i === active && 'bg-muted',
                )}
              >
                <span className="font-medium">{d.name}</span>
                {d.strength && <span className="text-sm">{d.strength}</span>}
                {d.genericName && <span className="text-sm text-muted-foreground">{d.genericName}</span>}
                {d.schedule !== 'NONE' && (
                  <span className="text-xs font-semibold text-pharmacy">{d.schedule}</span>
                )}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(drugs.length)}
              className={cn(
                'flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted',
                active === drugs.length && 'bg-muted',
              )}
            >
              <Pill className="size-4" aria-hidden />
              {t('emr.rx.useGeneric', { name: search })}
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
