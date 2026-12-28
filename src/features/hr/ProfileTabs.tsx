import { Upload } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { addHrEmployeeEvent, updateHrEmployee, uploadHrDocument } from '@/api/generated/hr/hr';
import type { HrEmployee, HrUpdateEmployee } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DeptSelect, NativeSelect } from './shared';
import { useHrAction } from './useHrAction';
import { DOCUMENT_KINDS, EVENT_TYPES, isoDay, splitList } from './utils';

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children ?? '—'}</dd>
    </div>
  );
}

/** Personal, statutory and bank details (IDs masked by the API) with an edit form. */
export function ProfileTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section>
        <h2 className="mb-2 font-semibold">{t('hr.profile.personal')}</h2>
        <dl>
          <Row label={t('hr.employees.mobile')}>{e.mobile}</Row>
          <Row label={t('hr.employees.email')}>{e.email}</Row>
          <Row label={t('hr.employees.dob')}>{e.dob ? <DateText value={e.dob} /> : null}</Row>
          <Row label={t('hr.employees.gender')}>{e.gender ? t(`hr.gender.${e.gender}`) : null}</Row>
          <Row label={t('hr.profile.address')}>{e.address}</Row>
          <Row label={t('hr.profile.confirmedOn')}>{e.confirmedOn ? <DateText value={e.confirmedOn} /> : null}</Row>
          {e.doctor && <Row label={t('hr.profile.doctor')}>{e.doctor.name}</Row>}
        </dl>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">{t('hr.employees.statutory')}</h2>
        <dl>
          <Row label={t('hr.employees.pan')}>{e.pan}</Row>
          <Row label={t('hr.employees.aadhaarLast4')}>{e.aadhaarLast4 ? `XXXX-XXXX-${e.aadhaarLast4}` : null}</Row>
          <Row label={t('hr.employees.uan')}>{e.uan}</Row>
          <Row label={t('hr.profile.esic')}>{e.esicNo}</Row>
          <Row label={t('hr.profile.bank')}>
            {e.bankAccount ? (
              <>
                {e.bankName} {e.bankAccount} {e.bankIfsc} ·{' '}
                <span className={e.bankVerified ? 'text-emerald-700' : 'text-amber-700'}>
                  {e.bankVerified ? t('hr.profile.verified') : t('hr.profile.notVerified')}
                </span>
              </>
            ) : null}
          </Row>
        </dl>
        <Can permission="hr.employee.manage">
          <Button variant="outline" className="mt-3 min-h-11" onClick={() => setEditing(!editing)}>
            {editing ? t('common.cancel') : t('hr.profile.edit')}
          </Button>
        </Can>
      </section>
      {editing && <EditForm e={e} onDone={() => setEditing(false)} />}
    </div>
  );
}

const FIELDS = ['mobile', 'email', 'address', 'pan', 'uan', 'esicNo', 'bankName', 'bankAccount', 'bankIfsc'] as const;

/** Changes only what was typed in; masked fields start empty ("leave blank to keep"). */
function EditForm({ e, onDone }: { e: HrEmployee; onDone: () => void }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [values, setValues] = useState<Record<string, string>>({ mobile: e.mobile, email: e.email ?? '', address: e.address ?? '' });
  const [bankVerified, setBankVerified] = useState(e.bankVerified);
  const masked = new Set(['pan', 'uan', 'esicNo', 'bankAccount', 'bankIfsc', 'bankName']);
  return (
    <form
      className="space-y-3 rounded-md border p-4 md:col-span-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        const body: Record<string, unknown> = {};
        for (const f of FIELDS) {
          const v = (values[f] ?? '').trim();
          if (masked.has(f) ? v !== '' : v !== ((e[f] as string | null) ?? '')) body[f] = v === '' ? null : ['pan', 'bankIfsc'].includes(f) ? v.toUpperCase() : v;
        }
        if (bankVerified !== e.bankVerified) body.bankVerified = bankVerified;
        if (!Object.keys(body).length) return onDone();
        void run(() => updateHrEmployee(e.id, body as HrUpdateEmployee), t('hr.profile.saved')).then((r) => r && onDone());
      }}
    >
      <p className="text-sm text-muted-foreground">{t('hr.profile.editHint')}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {FIELDS.map((f) => (
          <label key={f} className="space-y-1 text-sm">
            <span>{t(`hr.profile.fields.${f}`)}</span>
            <Input className="h-11" value={values[f] ?? ''} onChange={(ev) => setValues((v) => ({ ...v, [f]: ev.target.value }))} placeholder={masked.has(f) ? t('hr.profile.keep') : undefined} />
          </label>
        ))}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <Checkbox checked={bankVerified} onCheckedChange={(v) => setBankVerified(v === true)} />
        {t('hr.profile.bankVerified')}
      </label>
      <p className="text-sm text-amber-700">{t('hr.profile.bankWarning')}</p>
      <Button type="submit" className="min-h-11" disabled={busy}>
        {t('common.save')}
      </Button>
    </form>
  );
}

/** Job history (confirm, transfer, promotion, sign-in roles) and a form for the next event. */
export function HistoryTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [event, setEvent] = useState<(typeof EVENT_TYPES)[number]>(e.status === 'PROBATION' ? 'CONFIRM' : 'TRANSFER');
  const [effectiveOn, setEffectiveOn] = useState(isoDay(new Date()));
  const [departmentId, setDepartmentId] = useState('');
  const [designation, setDesignation] = useState('');
  const [grade, setGrade] = useState('');
  const [roles, setRoles] = useState(e.roles.join(', '));
  const [note, setNote] = useState('');
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_22rem]">
      <section>
        <h2 className="mb-2 font-semibold">{t('hr.history.title')}</h2>
        {e.events.length === 0 ? (
          <EmptyState title={t('hr.history.empty')} />
        ) : (
          <ol className="space-y-2 border-l-2 pl-4">
            {e.events.map((ev) => (
              <li key={ev.id} className="text-sm">
                <span className="font-medium">{t(`hr.event.${ev.event}`, { defaultValue: ev.event })}</span> ·{' '}
                <DateText value={ev.effectiveOn} />
                {ev.by && ` · ${ev.by.name}`}
                {ev.note && <div className="text-muted-foreground">{ev.note}</div>}
              </li>
            ))}
          </ol>
        )}
      </section>
      {e.status !== 'EXITED' && e.status !== 'OFFERED' && (
        <Can permission="hr.employee.manage">
          <form
            className="space-y-3 rounded-md border p-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              void run(
                () =>
                  addHrEmployeeEvent(e.id, {
                    event,
                    effectiveOn,
                    departmentId: event === 'TRANSFER' ? departmentId || null : undefined,
                    designation: event === 'PROMOTION' && designation.trim() ? designation.trim() : undefined,
                    grade: event === 'PROMOTION' && grade.trim() ? grade.trim() : undefined,
                    roles: event === 'ROLES' ? splitList(roles) : undefined,
                    note: note.trim() || undefined,
                  }),
                t('hr.history.saved'),
              ).then((r) => r && setNote(''));
            }}
          >
            <h3 className="font-medium">{t('hr.history.add')}</h3>
            <NativeSelect label={t('hr.history.event')} value={event} onChange={(v) => setEvent(v as typeof event)}>
              {EVENT_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`hr.event.${x}`)}
                </option>
              ))}
            </NativeSelect>
            <label className="block space-y-1 text-sm">
              <span>{t('hr.history.effectiveOn')}</span>
              <Input type="date" className="h-11" value={effectiveOn} onChange={(ev) => setEffectiveOn(ev.target.value)} />
            </label>
            {event === 'TRANSFER' && <DeptSelect value={departmentId} onChange={setDepartmentId} />}
            {event === 'PROMOTION' && (
              <>
                <label className="block space-y-1 text-sm">
                  <span>{t('hr.employees.designation')}</span>
                  <Input className="h-11" value={designation} onChange={(ev) => setDesignation(ev.target.value)} />
                </label>
                <label className="block space-y-1 text-sm">
                  <span>{t('hr.employees.grade')}</span>
                  <Input className="h-11" value={grade} onChange={(ev) => setGrade(ev.target.value)} />
                </label>
              </>
            )}
            {event === 'ROLES' && (
              <label className="block space-y-1 text-sm">
                <span>{t('hr.employees.roles')}</span>
                <Textarea rows={2} value={roles} onChange={(ev) => setRoles(ev.target.value)} />
              </label>
            )}
            <label className="block space-y-1 text-sm">
              <span>{t('hr.common.note')}</span>
              <Input className="h-11" value={note} onChange={(ev) => setNote(ev.target.value)} />
            </label>
            <Button type="submit" className="min-h-11 w-full" disabled={busy}>
              {t('common.save')}
            </Button>
          </form>
        </Can>
      )}
    </div>
  );
}

/** Scanned documents (PDF / image) with an upload form. */
export function DocumentsTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [kind, setKind] = useState<string>('ID_PROOF');
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_22rem]">
      <section>
        {e.documents.length === 0 ? (
          <EmptyState title={t('hr.documents.empty')} />
        ) : (
          <ul className="divide-y rounded-md border">
            {e.documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <span className="font-medium">{d.label}</span>
                <span className="text-muted-foreground">{t(`hr.documentKind.${d.kind}`, { defaultValue: d.kind })}</span>
                <DateText value={d.createdAt} />
                <a className="ml-auto underline-offset-4 hover:underline" href={d.url} target="_blank" rel="noreferrer">
                  {t('hr.documents.open')}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Can permission="hr.employee.manage">
        <form
          className="space-y-3 rounded-md border p-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!file) return;
            void run(() => uploadHrDocument(e.id, { kind, label: label.trim() || file.name }, file), t('hr.documents.uploaded')).then((r) => {
              if (r) {
                setFile(null);
                setLabel('');
              }
            });
          }}
        >
          <h3 className="font-medium">{t('hr.documents.upload')}</h3>
          <NativeSelect label={t('hr.documents.kind')} value={kind} onChange={setKind}>
            {DOCUMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`hr.documentKind.${k}`)}
              </option>
            ))}
          </NativeSelect>
          <label className="block space-y-1 text-sm">
            <span>{t('hr.documents.label')}</span>
            <Input className="h-11" value={label} onChange={(ev) => setLabel(ev.target.value)} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>{t('hr.documents.file')}</span>
            <Input type="file" accept="application/pdf,image/jpeg,image/png" className="h-11" onChange={(ev) => setFile(ev.target.files?.[0] ?? null)} />
          </label>
          <Button type="submit" className="min-h-11 w-full" disabled={busy || !file}>
            <Upload aria-hidden />
            {t('hr.documents.upload')}
          </Button>
        </form>
      </Can>
    </div>
  );
}
