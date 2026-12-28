import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  addHrCredential,
  decideHrPrivilege,
  reinstateHrPrivilege,
  requestHrPrivilege,
  revokeHrCredential,
  revokeHrPrivilege,
  suspendHrPrivilege,
  uploadHrCredentialFile,
  verifyHrCredential,
} from '@/api/generated/hr/hr';
import type { HrCredential, HrEmployee, HrPrivilege } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { NativeSelect, Status } from './shared';
import { useHrAction } from './useHrAction';
import { addDays, CREDENTIAL_TYPES, expiryTone, isoDay, VERIFY_METHODS } from './utils';

/** "valid till" with the expiry colour (red 30 days, amber 90). */
export function Expiry({ c }: { c: Pick<HrCredential, 'validTill' | 'daysLeft'> }) {
  const { t } = useTranslation();
  if (!c.validTill) return <span className="text-muted-foreground">{t('hr.credentials.noExpiry')}</span>;
  return (
    <span className="flex flex-wrap items-center gap-1">
      <DateText value={c.validTill} />
      {c.daysLeft != null && (
        <StatusBadge tone={expiryTone(c.daysLeft)}>
          {c.daysLeft < 0 ? t('hr.credentials.lapsed', { count: -c.daysLeft }) : t('hr.credentials.daysLeft', { count: c.daysLeft })}
        </StatusBadge>
      )}
    </span>
  );
}

/** Registrations and certificates: add, verify against the source, revoke, attach the scan. */
export function CredentialsTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      {e.credentials.length === 0 ? (
        <EmptyState title={t('hr.credentials.empty')} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.credentials.type')}</TableHead>
              <TableHead>{t('hr.credentials.number')}</TableHead>
              <TableHead>{t('hr.credentials.validTill')}</TableHead>
              <TableHead>{t('hr.common.status')}</TableHead>
              <TableHead>{t('hr.credentials.verified')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {e.credentials.map((c) => (
              <CredentialRow key={c.id} c={c} />
            ))}
          </TableBody>
        </Table>
      )}
      <Can permission="hr.credential.manage">
        <AddCredential employeeId={e.id} />
      </Can>
    </div>
  );
}

function CredentialRow({ c }: { c: HrCredential }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const { busy, run } = useHrAction();
  const [method, setMethod] = useState<(typeof VERIFY_METHODS)[number]>('PORTAL');
  const [revoking, setRevoking] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const manage = has('hr.credential.manage');
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{t(`hr.credentialType.${c.type}`)}</div>
        <div className="text-xs text-muted-foreground">
          {c.issuingBody}
          {c.hardStop ? ` · ${t('hr.credentials.hardStop')}` : ''}
        </div>
      </TableCell>
      <TableCell className="font-mono text-xs">{c.number}</TableCell>
      <TableCell>
        <Expiry c={c} />
      </TableCell>
      <TableCell>
        <Status value={c.state} />
        {c.revokeReason && <div className="text-xs text-muted-foreground">{c.revokeReason}</div>}
      </TableCell>
      <TableCell className="text-xs">
        {c.verifiedAt ? (
          <>
            {t(`hr.verifyMethod.${c.verifyMethod ?? 'PORTAL'}`)} · {c.verifiedBy?.name} · <DateText value={c.verifiedAt} />
          </>
        ) : (
          '—'
        )}
        {c.fileUrl && (
          <div>
            <a className="underline-offset-4 hover:underline" href={c.fileUrl} target="_blank" rel="noreferrer">
              {t('hr.credentials.scan')}
            </a>
          </div>
        )}
      </TableCell>
      <TableCell>
        {manage && c.state !== 'REVOKED' && (
          <div className="flex flex-wrap items-center gap-1">
            {c.state === 'PENDING' && (
              <>
                <NativeSelect className="h-9 w-28" label={t('hr.credentials.method')} value={method} onChange={(v) => setMethod(v as typeof method)}>
                  {VERIFY_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {t(`hr.verifyMethod.${m}`)}
                    </option>
                  ))}
                </NativeSelect>
                <Button size="sm" disabled={busy} onClick={() => void run(() => verifyHrCredential(c.id, { method }), t('hr.credentials.verifiedDone'))}>
                  {t('hr.credentials.verify')}
                </Button>
              </>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              className="sr-only"
              aria-label={t('hr.credentials.attach')}
              onChange={(ev) => {
                const f = ev.target.files?.[0];
                if (f) void run(() => uploadHrCredentialFile(c.id, f), t('hr.credentials.attached'));
              }}
            />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload aria-hidden />
              {t('hr.credentials.attach')}
            </Button>
            <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setRevoking(true)}>
              {t('hr.credentials.revoke')}
            </Button>
          </div>
        )}
        <ReasonDialog
          open={revoking}
          onOpenChange={setRevoking}
          title={t('hr.credentials.revokeTitle')}
          confirmLabel={t('hr.credentials.revoke')}
          minLength={3}
          pending={busy}
          onConfirm={(reason) => void run(() => revokeHrCredential(c.id, { reason }), t('hr.credentials.revoked')).then((r) => r && setRevoking(false))}
        />
      </TableCell>
    </TableRow>
  );
}

function AddCredential({ employeeId }: { employeeId: string }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [type, setType] = useState<(typeof CREDENTIAL_TYPES)[number]>('COUNCIL_REG');
  const [number, setNumber] = useState('');
  const [issuingBody, setIssuingBody] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTill, setValidTill] = useState('');
  const [hardStop, setHardStop] = useState(true);
  const needsTill = type === 'COUNCIL_REG';
  return (
    <form
      className="grid gap-3 rounded-md border p-4 sm:grid-cols-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        void run(
          () =>
            addHrCredential(employeeId, {
              type,
              number: number.trim(),
              issuingBody: issuingBody.trim(),
              validFrom: validFrom || null,
              validTill: validTill || null,
              hardStop,
            }),
          t('hr.credentials.added'),
        ).then((r) => {
          if (r) {
            setNumber('');
            setValidFrom('');
            setValidTill('');
          }
        });
      }}
    >
      <h3 className="font-medium sm:col-span-3">{t('hr.credentials.add')}</h3>
      <label className="space-y-1 text-sm">
        <span>{t('hr.credentials.type')}</span>
        <NativeSelect
          value={type}
          onChange={(v) => {
            setType(v as typeof type);
            setHardStop(v === 'COUNCIL_REG');
          }}
        >
          {CREDENTIAL_TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`hr.credentialType.${x}`)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.credentials.number')}</span>
        <Input className="h-11" value={number} onChange={(ev) => setNumber(ev.target.value)} required />
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.credentials.issuingBody')}</span>
        <Input className="h-11" value={issuingBody} onChange={(ev) => setIssuingBody(ev.target.value)} required />
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.credentials.validFrom')}</span>
        <Input type="date" className="h-11" value={validFrom} onChange={(ev) => setValidFrom(ev.target.value)} />
      </label>
      <label className="space-y-1 text-sm">
        <span>
          {t('hr.credentials.validTill')}
          {needsTill && <span className="text-destructive"> *</span>}
        </span>
        <Input type="date" className="h-11" value={validTill} onChange={(ev) => setValidTill(ev.target.value)} required={needsTill} />
      </label>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm">
        <Checkbox checked={hardStop} onCheckedChange={(v) => setHardStop(v === true)} />
        {t('hr.credentials.hardStopLabel')}
      </label>
      <Button type="submit" className="min-h-11 sm:col-span-3 sm:w-fit" disabled={busy || !number.trim() || !issuingBody.trim() || (needsTill && !validTill)}>
        {t('hr.credentials.add')}
      </Button>
    </form>
  );
}

/** Clinical privileges: request (HR), grant with a review date / reject (committee), suspend, reinstate, revoke. */
export function PrivilegesTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [code, setCode] = useState('');
  const [level, setLevel] = useState<'INDEPENDENT' | 'SUPERVISED'>('INDEPENDENT');
  return (
    <div className="space-y-6">
      {e.privileges.length === 0 ? <EmptyState title={t('hr.privileges.empty')} /> : <PrivilegeTable rows={e.privileges} />}
      {e.status !== 'EXITED' && (
        <Can permission="hr.employee.manage">
          <form
            className="flex flex-wrap items-end gap-3 rounded-md border p-4"
            onSubmit={(ev) => {
              ev.preventDefault();
              void run(() => requestHrPrivilege(e.id, { code, level }), t('hr.privileges.requested')).then((r) => r && setCode(''));
            }}
          >
            <label className="space-y-1 text-sm">
              <span>{t('hr.privileges.code')}</span>
              <Input className="h-11 w-56 uppercase" value={code} placeholder="PRESCRIBE" onChange={(ev) => setCode(ev.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))} />
            </label>
            <label className="space-y-1 text-sm">
              <span>{t('hr.privileges.level')}</span>
              <NativeSelect className="w-44" value={level} onChange={(v) => setLevel(v as typeof level)}>
                <option value="INDEPENDENT">{t('hr.privilegeLevel.INDEPENDENT')}</option>
                <option value="SUPERVISED">{t('hr.privilegeLevel.SUPERVISED')}</option>
              </NativeSelect>
            </label>
            <Button type="submit" className="min-h-11" disabled={busy || !/^[A-Z][A-Z0-9_]{0,39}$/.test(code)}>
              {t('hr.privileges.request')}
            </Button>
            <p className="w-full text-xs text-muted-foreground">{t('hr.privileges.codeHint')}</p>
          </form>
        </Can>
      )}
    </div>
  );
}

/** Privileges with the committee's actions (shared by the employee page and the committee queue). */
export function PrivilegeTable({ rows, showEmployee }: { rows: (HrPrivilege & { employee?: { id: string; name: string; empNo: string } })[]; showEmployee?: boolean }) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {showEmployee && <TableHead>{t('hr.employees.name')}</TableHead>}
          <TableHead>{t('hr.privileges.code')}</TableHead>
          <TableHead>{t('hr.privileges.level')}</TableHead>
          <TableHead>{t('hr.common.status')}</TableHead>
          <TableHead>{t('hr.privileges.reviewDue')}</TableHead>
          <TableHead>{t('common.actions')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((p) => (
          <PrivilegeRow key={p.id} p={p} showEmployee={showEmployee} />
        ))}
      </TableBody>
    </Table>
  );
}

function PrivilegeRow({ p, showEmployee }: { p: HrPrivilege & { employee?: { id: string; name: string; empNo: string } }; showEmployee?: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const { busy, run } = useHrAction();
  const [reviewDue, setReviewDue] = useState(addDays(isoDay(new Date()), 730));
  const [asking, setAsking] = useState<null | 'reject' | 'suspend' | 'revoke'>(null);
  const approver = has('hr.privilege.approve');
  return (
    <TableRow>
      {showEmployee && (
        <TableCell>
          <Link className="font-medium underline-offset-4 hover:underline" to={`/hr/employees/${p.employee?.id ?? ''}`}>
            {p.employee?.name}
          </Link>
          <div className="font-mono text-xs text-muted-foreground">{p.employee?.empNo}</div>
        </TableCell>
      )}
      <TableCell className="font-mono">{p.code}</TableCell>
      <TableCell>{t(`hr.privilegeLevel.${p.level}`)}</TableCell>
      <TableCell>
        <Status value={p.status} />
        {(p.suspendReason || p.decisionNote) && <div className="text-xs text-muted-foreground">{p.suspendReason ?? p.decisionNote}</div>}
      </TableCell>
      <TableCell>
        {p.reviewDue ? <DateText value={p.reviewDue} /> : '—'}
        {p.reviewOverdue && <StatusBadge tone="danger">{t('hr.privileges.overdue')}</StatusBadge>}
      </TableCell>
      <TableCell>
        {approver && (
          <div className="flex flex-wrap items-center gap-1">
            {p.status === 'REQUESTED' && (
              <>
                <Input type="date" aria-label={t('hr.privileges.reviewDue')} className="h-9 w-40" value={reviewDue} onChange={(ev) => setReviewDue(ev.target.value)} />
                <Button size="sm" disabled={busy || !reviewDue} onClick={() => void run(() => decideHrPrivilege(p.id, { approve: true, reviewDue }), t('hr.privileges.granted'))}>
                  {t('hr.privileges.grant')}
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking('reject')}>
                  {t('hr.common.reject')}
                </Button>
              </>
            )}
            {p.status === 'ACTIVE' && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking('suspend')}>
                {t('hr.privileges.suspend')}
              </Button>
            )}
            {p.status === 'SUSPENDED' && (
              <Button size="sm" disabled={busy} onClick={() => void run(() => reinstateHrPrivilege(p.id, {}), t('hr.privileges.reinstated'))}>
                {t('hr.privileges.reinstate')}
              </Button>
            )}
            {(p.status === 'ACTIVE' || p.status === 'SUSPENDED') && (
              <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setAsking('revoke')}>
                {t('hr.privileges.revoke')}
              </Button>
            )}
          </div>
        )}
        <ReasonDialog
          open={asking !== null}
          onOpenChange={(o) => !o && setAsking(null)}
          title={asking ? t(`hr.privileges.${asking}Title`, { code: p.code }) : ''}
          confirmLabel={asking ? t(`hr.privileges.${asking === 'reject' ? 'rejectAction' : asking}`) : ''}
          minLength={3}
          pending={busy}
          onConfirm={(reason) => {
            const action =
              asking === 'reject'
                ? () => decideHrPrivilege(p.id, { approve: false, note: reason })
                : asking === 'suspend'
                  ? () => suspendHrPrivilege(p.id, { reason })
                  : () => revokeHrPrivilege(p.id, { reason });
            void run(action, t('hr.privileges.saved')).then((r) => r && setAsking(null));
          }}
        />
      </TableCell>
    </TableRow>
  );
}
