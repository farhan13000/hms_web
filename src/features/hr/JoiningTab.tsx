import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useListUsers } from '@/api/generated/admin-users/admin-users';
import { joinHrEmployee, setHrOnboardingItem } from '@/api/generated/hr/hr';
import type { HrEmployee } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useHrAction } from './useHrAction';
import { CLINICAL, hrErrorText, invalidateHr, isoDay } from './utils';

/**
 * The joining wizard (spec F2): 1 tick the checklist, 2 clinical staff need a verified council registration,
 * 3 join: the sign-in is made with the employee's roles (or an existing one is linked).
 */
export function JoiningTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const canManage = has('hr.employee.manage');
  const { busy, run } = useHrAction();
  const mandatoryOpen = e.onboarding.filter((i) => i.mandatory && !i.done).length;
  const clinical = (CLINICAL as readonly string[]).includes(e.category);
  const councilOk = !clinical || e.credentials.some((c) => c.type === 'COUNCIL_REG' && c.state !== 'PENDING' && c.state !== 'EXPIRED' && c.state !== 'REVOKED');
  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label={t('hr.joining.steps')}>
        <Step n={1} done={mandatoryOpen === 0} label={t('hr.joining.step1')} />
        {clinical && <Step n={2} done={councilOk} label={t('hr.joining.step2')} />}
        <Step n={clinical ? 3 : 2} done={false} label={t('hr.joining.step3')} />
      </ol>

      <section>
        <h2 className="mb-2 font-semibold">{t('hr.joining.checklist', { count: mandatoryOpen })}</h2>
        <ul className="divide-y rounded-md border">
          {e.onboarding.map((item) => (
            <li key={item.key} className="flex flex-wrap items-center gap-3 p-2 text-sm">
              <label className="flex min-h-11 flex-1 items-center gap-3">
                <Checkbox
                  checked={item.done}
                  disabled={!canManage || busy}
                  onCheckedChange={(v) => void run(() => setHrOnboardingItem(e.id, item.key, { done: v === true }))}
                />
                <span>
                  {item.label}
                  {item.mandatory && <span className="ml-1 text-destructive">*</span>}
                </span>
              </label>
              {item.done && item.doneBy && (
                <span className="text-xs text-muted-foreground">
                  {item.doneBy.name}
                  {item.note ? ` · ${item.note}` : ''}
                </span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-muted-foreground">{t('hr.joining.mandatoryHint')}</p>
      </section>

      {clinical && !councilOk && (
        <p role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          {t('hr.joining.needCouncil')}
        </p>
      )}

      {canManage && <JoinForm e={e} ready={mandatoryOpen === 0 && councilOk} />}
    </div>
  );
}

function Step({ n, done, label }: { n: number; done: boolean; label: string }) {
  return (
    <li className={cn('flex items-center gap-2 rounded-full border px-3 py-1', done && 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100')}>
      <span className="flex size-6 items-center justify-center rounded-full border text-xs font-semibold">{done ? <Check className="size-4" aria-hidden /> : n}</span>
      {label}
    </li>
  );
}

function JoinForm({ e, ready }: { e: HrEmployee; ready: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const [busy, setJoining] = useState(false);
  const [joinDate, setJoinDate] = useState(e.joinDate <= isoDay(new Date()) ? e.joinDate : isoDay(new Date()));
  const [mode, setMode] = useState<'new' | 'link'>('new');
  const [username, setUsername] = useState(e.name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 32));
  const [linkUserId, setLinkUserId] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const users = useListUsers({ search: search.trim(), pageSize: 8 }, { query: { enabled: mode === 'link' && search.trim().length >= 2 && has('admin.users.view') } });

  if (password) {
    return (
      <section role="status" className="rounded-md border border-emerald-600 p-4">
        <h2 className="font-semibold">{t('hr.joining.joined')}</h2>
        <p className="mt-1 text-sm">{t('hr.joining.tempPassword')}</p>
        <p className="mt-2 font-mono text-lg">{password}</p>
      </section>
    );
  }

  return (
    <form
      className="space-y-3 rounded-md border p-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        setError(null);
        setJoining(true);
        joinHrEmployee(e.id, {
          joinDate,
          username: mode === 'new' ? username.trim() : undefined,
          linkUserId: mode === 'link' ? linkUserId : undefined,
        })
          .then(async (r) => {
            toast.success(t('hr.joining.joined'));
            if (r.temporaryPassword) setPassword(r.temporaryPassword);
            await invalidateHr(queryClient);
          })
          // shown next to the form, not as a toast: the person needs to read it and act on it
          .catch((err: unknown) => setError(hrErrorText(t, err)))
          .finally(() => setJoining(false));
      }}
    >
      <h2 className="font-semibold">{t('hr.joining.join')}</h2>
      {!ready && <p className="text-sm text-muted-foreground">{t('hr.joining.notReady')}</p>}
      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}
      <label className="block max-w-xs space-y-1 text-sm">
        <span>{t('hr.joining.joinDate')}</span>
        <Input type="date" className="h-11" value={joinDate} max={isoDay(new Date())} onChange={(ev) => setJoinDate(ev.target.value)} />
      </label>
      <div role="radiogroup" aria-label={t('hr.joining.signIn')} className="flex flex-wrap gap-4 text-sm">
        <label className="flex min-h-11 items-center gap-2">
          <input type="radio" name="join-mode" checked={mode === 'new'} onChange={() => setMode('new')} />
          {t('hr.joining.newSignIn')}
        </label>
        {has('admin.users.view') && (
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="join-mode" checked={mode === 'link'} onChange={() => setMode('link')} />
            {t('hr.joining.linkSignIn')}
          </label>
        )}
      </div>
      {mode === 'new' ? (
        <label className="block max-w-xs space-y-1 text-sm">
          <span>{t('hr.joining.username')}</span>
          <Input className="h-11" value={username} onChange={(ev) => setUsername(ev.target.value.toLowerCase())} />
          <span className="text-xs text-muted-foreground">{t('hr.joining.usernameHint')}</span>
        </label>
      ) : (
        <div className="max-w-md space-y-2">
          <Input className="h-11" aria-label={t('hr.joining.findUser')} placeholder={t('hr.joining.findUser')} value={search} onChange={(ev) => setSearch(ev.target.value)} />
          <ul className="divide-y rounded-md border">
            {users.data?.items.map((u) => (
              <li key={u.id}>
                <label className="flex min-h-11 items-center gap-2 px-3 text-sm">
                  <input type="radio" name="link-user" checked={linkUserId === u.id} onChange={() => setLinkUserId(u.id)} />
                  {u.name} <span className="font-mono text-xs text-muted-foreground">{u.username}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button type="submit" className="min-h-11" disabled={busy || (mode === 'new' ? username.trim().length < 3 : !linkUserId)}>
        {t('hr.joining.join')}
      </Button>
    </form>
  );
}
