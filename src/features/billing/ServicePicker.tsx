import { Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListServiceOptions } from '@/api/generated/masters-services/masters-services';
import type { ServiceOption } from '@/api/generated/model';
import { Money } from '@/components/hms/Money';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';

/** Search the rate list by code or name; Enter or a click adds the service (qty 1, changed on the bill after). */
export function ServicePicker({
  disabled,
  onPick,
}: {
  disabled?: boolean;
  onPick: (service: ServiceOption) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const search = useDeferredValue(text.trim());
  const enabled = search.length >= 2;
  const options = useListServiceOptions(
    { search, limit: 10 },
    { query: { enabled, staleTime: 60_000, placeholderData: (prev) => prev } },
  );
  const items = enabled ? (options.data ?? []) : [];
  const pick = (s: ServiceOption) => {
    onPick(s);
    setText('');
  };
  return (
    <div className="space-y-1">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (items[0]) pick(items[0]);
        }}
      >
        <InputGroup className="h-11">
          <InputGroupAddon>
            <Search aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            autoComplete="off"
            disabled={disabled}
            aria-label={t('billing.services.search')}
            placeholder={t('billing.services.placeholder')}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </InputGroup>
      </form>
      {enabled && (
        <ul aria-label={t('billing.services.results')} className="divide-y rounded-md border">
          {items.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => pick(s)}
                className="flex min-h-11 w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
              >
                <span>
                  <span className="font-medium">{s.name}</span>{' '}
                  <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
                </span>
                <span className="text-sm">
                  <Money paise={s.rate} />
                  {s.gstRateBp > 0 && (
                    <span className="text-muted-foreground">
                      {' '}
                      + {t('billing.gstRate', { rate: s.gstRateBp / 100 })}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
          {options.isFetched && items.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted-foreground">
              {t('billing.services.none', { q: search })}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
