import { useQueryClient } from '@tanstack/react-query';
import { FileUp, Printer, Ticket } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useReactToPrint } from 'react-to-print';
import { toast } from 'sonner';
import { issueIpdPass, revokeIpdPass, uploadIpdDocument } from '@/api/generated/ipd/ipd';
import type { IpdAdmissionDetail, IpdPass, UploadIpdDocumentKind } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { useHospitalName } from '@/app/layout/hospital';
import { usePermission, usePermissions } from '@/auth/usePermission';
import { Barcode } from '@/components/hms/Barcode';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { invalidateIpd, ipdErrorText } from './utils';

const DOC_KINDS = [
  'GENERAL_CONSENT',
  'FINANCIAL_CONSENT',
  'PHOTO_ID',
  'UPGRADE_CONSENT',
  'LAMA_FORM',
  'DAMA_FORM',
  'REFERRAL_LETTER',
  'OTHER',
] as const satisfies readonly UploadIpdDocumentKind[];
const DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const DOC_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The code printed on a pass. The gate reads it back with a scanner. Today this is a Code 128 barcode of the signed
 * pass text (JsBarcode is in the stack); a QR code would be shorter, and only this component changes if one is added.
 */
export function PassCode({ value }: { value: string }) {
  return <Barcode value={value} height={48} width={1} />;
}

/** Attendant / visitor passes (W8): issue, print, revoke. Only one active attendant pass at a time (API rule). */
export function PassesCard({ admission }: { admission: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canManage = usePermission('ipd.pass.manage');
  const open = admission.status === 'ADMITTED' || admission.status === 'DISCHARGE_ADVISED';
  const [issuing, setIssuing] = useState(false);
  const [revoking, setRevoking] = useState<IpdPass | null>(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState<IpdPass | null>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef: printRef,
    pageStyle: '@page { size: 85mm 55mm; margin: 3mm; }',
    documentTitle: printing?.passNo ?? 'pass',
    onAfterPrint: () => setPrinting(null),
  });

  const revoke = async (reason: string) => {
    if (!revoking) return;
    setBusy(true);
    try {
      await revokeIpdPass(revoking.id, { reason });
      toast.success(t('ipd.pass.revoked', { no: revoking.passNo }));
      setRevoking(null);
      await invalidateIpd(queryClient);
    } catch (err) {
      toast.error(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const startPrint = (pass: IpdPass) => {
    setPrinting(pass);
    // let React render the pass into the hidden node first
    setTimeout(() => print(), 0);
  };

  return (
    <section className="rounded-lg border p-4" aria-labelledby="passes-title">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="passes-title" className="font-semibold">
          {t('ipd.pass.title')}
        </h2>
        {canManage && open && (
          <Button variant="outline" className="min-h-11" onClick={() => setIssuing(true)}>
            <Ticket aria-hidden />
            {t('ipd.pass.issue')}
          </Button>
        )}
      </div>
      {admission.passes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ipd.pass.none')}</p>
      ) : (
        <ul className="divide-y">
          {admission.passes.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2" data-testid={`pass-${p.passNo}`}>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {p.name} <span className="text-muted-foreground">({p.relation})</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {p.passNo} · {t(`ipd.passType.${p.type}`)} · {p.mobile}
                </p>
              </div>
              <StatusBadge tone={p.status === 'ACTIVE' ? 'success' : 'neutral'}>
                {t(`ipd.passStatus.${p.status}`)}
              </StatusBadge>
              {p.status === 'ACTIVE' && (
                <>
                  <Button variant="outline" className="min-h-11" onClick={() => startPrint(p)}>
                    <Printer aria-hidden />
                    {t('ipd.pass.print')}
                  </Button>
                  {canManage && (
                    <Button variant="ghost" className="min-h-11" onClick={() => setRevoking(p)}>
                      {t('ipd.pass.revoke')}
                    </Button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <IssuePassDialog admission={admission} open={issuing} onOpenChange={setIssuing} onIssued={startPrint} />
      <ReasonDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={t('ipd.pass.revokeTitle', { no: revoking?.passNo ?? '' })}
        description={t('ipd.pass.revokeText')}
        confirmLabel={t('ipd.pass.revoke')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void revoke(reason)}
      />
      <div className="hidden">
        <div ref={printRef}>{printing && <PrintedPass admission={admission} pass={printing} />}</div>
      </div>
    </section>
  );
}

function PrintedPass({ admission, pass }: { admission: IpdAdmissionDetail; pass: IpdPass }) {
  const { t } = useTranslation();
  const hospital = useHospitalName();
  return (
    <div className="space-y-1 text-[11px] text-black" data-testid="print-pass">
      <p className="text-center font-bold">{hospital}</p>
      <p className="text-center text-sm font-bold uppercase">{t(`ipd.passType.${pass.type}`)}</p>
      <p>
        <b>{pass.name}</b> ({pass.relation}) · {pass.mobile}
      </p>
      <p>
        {t('ipd.pass.forPatient', { name: admission.patient.fullName, ipNo: admission.ipNo })}
        {admission.bed ? ` · ${admission.bed.ward.name} ${admission.bed.code}` : ''}
      </p>
      <p>
        {pass.passNo} · {t('ipd.pass.validFrom', { at: formatDateTime(pass.validFrom) })}
      </p>
      <PassCode value={pass.qr} />
    </div>
  );
}

function IssuePassDialog({
  admission,
  open,
  onOpenChange,
  onIssued,
}: {
  admission: IpdAdmissionDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onIssued: (pass: IpdPass) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const hasAttendant = admission.passes.some((p) => p.type === 'ATTENDANT' && p.status === 'ACTIVE');
  const [v, setV] = useState({ type: hasAttendant ? 'VISITOR' : 'ATTENDANT', name: '', relation: '', mobile: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need: Record<string, string> = {};
    if (v.name.trim().length < 2) need.name = t('validation.required');
    if (v.relation.trim().length < 2) need.relation = t('validation.required');
    if (!/^[6-9]\d{9}$/.test(v.mobile.trim())) need.mobile = t('ipd.pass.mobileInvalid');
    setErrors(need);
    if (Object.keys(need).length) return;
    setBusy(true);
    setError(null);
    try {
      const pass = await issueIpdPass(admission.id, {
        type: v.type as 'ATTENDANT' | 'VISITOR',
        name: v.name.trim(),
        relation: v.relation.trim(),
        mobile: v.mobile.trim(),
      });
      toast.success(t('ipd.pass.issued', { no: pass.passNo }));
      await invalidateIpd(queryClient);
      onOpenChange(false);
      setV({ type: 'VISITOR', name: '', relation: '', mobile: '' });
      onIssued(pass);
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.errors?.length) setErrors(Object.fromEntries(problem.errors.map((x) => [x.path, x.message])));
      setError(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const text = (key: 'name' | 'relation' | 'mobile', inputMode?: 'tel') => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`${id}-${key}`}>{t(`ipd.pass.${key}`)}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        className="h-11"
        inputMode={inputMode}
        value={v[key]}
        onChange={set(key)}
        aria-invalid={!!errors[key]}
      />
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('ipd.pass.issueTitle')}</DialogTitle>
            <DialogDescription>{t('ipd.pass.issueText')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-type`}>{t('ipd.pass.type')}</FieldLabel>
            <NativeSelect
              id={`${id}-type`}
              value={v.type}
              onChange={set('type')}
              options={(['ATTENDANT', 'VISITOR'] as const).map((x) => [x, t(`ipd.passType.${x}`)])}
            />
          </Field>
          {v.type === 'ATTENDANT' && hasAttendant && (
            <p className="text-sm text-amber-800">{t('ipd.pass.oneAttendant')}</p>
          )}
          {text('name')}
          {text('relation')}
          {text('mobile', 'tel')}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {t('ipd.pass.issueAndPrint')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Signed consents and forms (BR-14): PDF / JPEG / PNG up to 5 MB, stored by the API; each opens by a signed link. */
export function DocumentsCard({ admission }: { admission: IpdAdmissionDetail }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const can = usePermissions();
  const canUpload = can('ipd.admit') || can('ipd.discharge') || can('ipd.transfer');
  const [kind, setKind] = useState<UploadIpdDocumentKind>('GENERAL_CONSENT');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async () => {
    if (!file) return;
    if (!DOC_TYPES.includes(file.type)) return setError(t('ipd.doc.badType'));
    if (file.size > DOC_MAX_BYTES) return setError(t('ipd.doc.tooBig'));
    setBusy(true);
    setError(null);
    try {
      await uploadIpdDocument(admission.id, { kind }, file);
      toast.success(t('ipd.doc.uploaded', { kind: t(`ipd.docKind.${kind}`) }));
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      await invalidateIpd(queryClient);
    } catch (err) {
      setError(ipdErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-lg border p-4" aria-labelledby="docs-title">
      <h2 id="docs-title" className="mb-3 font-semibold">
        {t('ipd.doc.title')}
      </h2>
      {admission.documents.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ipd.doc.none')}</p>
      ) : (
        <ul className="mb-3 divide-y">
          {admission.documents.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 py-2">
              <a href={d.url} target="_blank" rel="noreferrer" className="min-h-11 flex-1 content-center underline">
                {t(`ipd.docKind.${d.kind}`)}
              </a>
              <span className="text-xs text-muted-foreground">
                {d.uploadedBy.name} · {formatDateTime(d.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <div className="flex flex-wrap items-end gap-2">
          <Field className="w-56">
            <FieldLabel htmlFor={`${id}-kind`}>{t('ipd.doc.kind')}</FieldLabel>
            <NativeSelect
              id={`${id}-kind`}
              value={kind}
              onChange={(e) => setKind(e.target.value as UploadIpdDocumentKind)}
              options={DOC_KINDS.map((k) => [k, t(`ipd.docKind.${k}`)])}
            />
          </Field>
          <Field className="w-64">
            <FieldLabel htmlFor={`${id}-file`}>{t('ipd.doc.file')}</FieldLabel>
            <Input
              id={`${id}-file`}
              ref={fileRef}
              type="file"
              accept={DOC_TYPES.join(',')}
              className="h-11"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </Field>
          <Button className="min-h-11" disabled={!file || busy} onClick={() => void upload()}>
            <FileUp aria-hidden />
            {t('ipd.doc.upload')}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
