import { Check, ChevronsUpDown, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListUsers } from '@/api/generated/admin-users/admin-users';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/**
 * Optional link from a doctor to a sign-in account (so the doctor later sees their own OPD queue).
 * Lists active users with the DOCTOR role; the search runs on the server.
 */
export function DoctorLoginPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string | null;
  onChange: (userId: string | null) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const users = useListUsers({ search: search.trim() || undefined, active: 'true', pageSize: 100 });
  const doctors = (users.data?.items ?? []).filter((u) => u.roles.includes('DOCTOR'));
  const selected = users.data?.items.find((u) => u.id === value);

  return (
    <div className="flex gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="min-h-11 flex-1 justify-between font-normal"
          >
            <span className={cn('truncate', !value && 'text-muted-foreground')}>
              {value
                ? selected
                  ? `${selected.name} (${selected.username})`
                  : t('masters.doctors.loginLinked')
                : t('masters.doctors.noLogin')}
            </span>
            <ChevronsUpDown className="opacity-50" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          {/* shouldFilter off: the server already filtered by the search text */}
          <Command shouldFilter={false}>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder={t('masters.doctors.loginSearch')}
            />
            <CommandList>
              <CommandEmpty>
                {users.isPending ? t('common.loading') : t('masters.doctors.loginNone')}
              </CommandEmpty>
              <CommandGroup>
                {doctors.map((u) => (
                  <CommandItem
                    key={u.id}
                    value={u.id}
                    className="min-h-11"
                    onSelect={() => {
                      onChange(u.id);
                      setOpen(false);
                    }}
                  >
                    <Check className={cn(u.id === value ? 'opacity-100' : 'opacity-0')} aria-hidden />
                    {u.name} <span className="text-muted-foreground">({u.username})</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={t('masters.doctors.loginRemove')}
          onClick={() => onChange(null)}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
