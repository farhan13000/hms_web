import { Search } from 'lucide-react';
import { useDeferredValue, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import type { StockItem } from '@/api/generated/model';
import { useListStockItems } from '@/api/generated/stock/stock';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { cn } from '@/lib/utils';

/**
 * Find an active item by code, name, generic name or barcode. A scanner types the barcode and Enter, which takes the
 * first match, so scanning and typing work the same way. Arrow keys move through the list.
 * onSubmitText (the sale counter) gets Enter first, to look the text up as an exact barcode or code; when it
 * finds nothing the first match is taken as usual.
 */
export function ItemSearch({
  onPick,
  label,
  placeholder,
  autoFocus,
  ref,
  className,
  onSubmitText,
}: {
  onPick: (item: StockItem) => void;
  onSubmitText?: (text: string) => Promise<boolean>;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  ref?: Ref<HTMLInputElement>;
  className?: string;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const search = useDeferredValue(text.trim());
  const enabled = search.length >= 2;
  const list = useListStockItems(
    { search, active: 'true', page: 1, pageSize: 8 },
    { query: { enabled, staleTime: 30_000, placeholderData: (prev) => prev } },
  );
  const items = enabled ? (list.data?.items ?? []) : [];
  const pick = (item: StockItem) => {
    onPick(item);
    setText('');
    setActive(0);
  };
  return (
    <div className={cn('relative', className)}>
      <InputGroup className="h-11">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          ref={ref}
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          aria-label={label}
          placeholder={placeholder ?? t('stock.itemSearch.placeholder')}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              const typed = text.trim();
              const item = items[active] ?? items[0];
              const fallback = () => {
                if (item && search === typed) pick(item);
              };
              if (onSubmitText && typed && active === 0) {
                void onSubmitText(typed).then((found) => {
                  if (found) {
                    setText('');
                    setActive(0);
                  } else fallback();
                });
              } else fallback();
            } else if (e.key === 'Escape') {
              setText('');
            }
          }}
        />
      </InputGroup>
      {enabled && (
        <ul
          aria-label={t('stock.itemSearch.results')}
          className="absolute z-20 mt-1 w-full min-w-80 divide-y rounded-md border bg-popover shadow-md"
        >
          {items.map((item, i) => (
            <li key={item.id}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(item)}
                className={cn(
                  'flex min-h-11 w-full flex-wrap items-baseline gap-x-2 px-3 py-2 text-left hover:bg-muted',
                  i === active && 'bg-muted',
                )}
              >
                <span className="font-medium">{item.name}</span>
                {item.strength && <span className="text-sm">{item.strength}</span>}
                <span className="font-mono text-xs text-muted-foreground">{item.code}</span>
                {item.schedule !== 'NONE' && (
                  <span className="text-xs font-semibold text-pharmacy">{item.schedule}</span>
                )}
              </button>
            </li>
          ))}
          {list.isFetched && items.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {t('stock.itemSearch.none', { q: search })}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
