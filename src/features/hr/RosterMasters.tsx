import { Clock, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createHrShift, setHrRosterRequirements, updateHrShift, useGetHrRosterRequirements, useListHrShifts } from '@/api/generated/hr/hr';
import type { HrShift } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useHrAction } from './useHrAction';

/** Shift master: times of M / E / N / G (OFF has no times). */
export function ShiftsButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
        <Clock aria-hidden />
        {t('hr.shifts.title')}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{t('hr.shifts.title')}</SheetTitle>
            <SheetDescription>{t('hr.shifts.text')}</SheetDescription>
          </SheetHeader>
          {open && <ShiftsBody />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function ShiftsBody() {
  const { t } = useTranslation();
  const { data } = useListHrShifts();
  const { busy, run } = useHrAction();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:00');
  const [isNight, setIsNight] = useState(false);
  return (
    <div className="space-y-4 px-4 pb-4">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('hr.shifts.code')}</TableHead>
            <TableHead>{t('hr.shifts.name')}</TableHead>
            <TableHead>{t('hr.shifts.time')}</TableHead>
            <TableHead>{t('hr.shifts.active')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data?.map((s) => <ShiftRow key={s.id} shift={s} />)}
        </TableBody>
      </Table>
      <form
        className="grid gap-2 rounded-md border p-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => createHrShift({ code, name, start, end, isNight }), t('hr.shifts.added')).then((r) => {
            if (r) {
              setCode('');
              setName('');
            }
          });
        }}
      >
        <h3 className="font-medium sm:col-span-2">{t('hr.shifts.add')}</h3>
        <label className="space-y-1 text-sm">
          <span>{t('hr.shifts.code')}</span>
          <Input className="h-11" value={code} maxLength={10} onChange={(e) => setCode(e.target.value.toUpperCase())} required />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t('hr.shifts.name')}</span>
          <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t('hr.shifts.start')}</span>
          <Input className="h-11" type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t('hr.shifts.end')}</span>
          <Input className="h-11" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <Checkbox checked={isNight} onCheckedChange={(v) => setIsNight(v === true)} />
          {t('hr.shifts.night')}
        </label>
        <Button type="submit" className="min-h-11" disabled={busy || !code || !name}>
          {t('hr.shifts.add')}
        </Button>
      </form>
    </div>
  );
}

function ShiftRow({ shift }: { shift: HrShift }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [start, setStart] = useState(shift.start);
  const [end, setEnd] = useState(shift.end);
  const changed = start !== shift.start || end !== shift.end;
  return (
    <TableRow>
      <TableCell className="font-mono">{shift.code}</TableCell>
      <TableCell>{shift.name}</TableCell>
      <TableCell>
        {shift.isOff ? (
          '—'
        ) : (
          <div className="flex items-center gap-1">
            <Input aria-label={t('hr.shifts.startOf', { code: shift.code })} className="h-9 w-28" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            <Input aria-label={t('hr.shifts.endOf', { code: shift.code })} className="h-9 w-28" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            {changed && (
              <Button size="sm" disabled={busy} onClick={() => void run(() => updateHrShift(shift.id, { start, end }), t('hr.shifts.saved'))}>
                {t('common.save')}
              </Button>
            )}
          </div>
        )}
      </TableCell>
      <TableCell>
        <Checkbox
          aria-label={t('hr.shifts.activeOf', { code: shift.code })}
          checked={shift.isActive}
          disabled={busy || shift.isOff}
          onCheckedChange={(v) => void run(() => updateHrShift(shift.id, { isActive: v === true }), t('hr.shifts.saved'))}
        />
      </TableCell>
    </TableRow>
  );
}

/** Minimum staff per shift for the department (all categories; per-category rows set elsewhere are kept). */
export function RequirementsButton({ departmentId }: { departmentId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
        <Users aria-hidden />
        {t('hr.requirements.title')}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t('hr.requirements.title')}</SheetTitle>
            <SheetDescription>{t('hr.requirements.text')}</SheetDescription>
          </SheetHeader>
          {open && <RequirementsBody departmentId={departmentId} onDone={() => setOpen(false)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function RequirementsBody({ departmentId, onDone }: { departmentId: string; onDone: () => void }) {
  const { t } = useTranslation();
  const shifts = useListHrShifts();
  const req = useGetHrRosterRequirements({ departmentId });
  const { busy, run } = useHrAction();
  const [values, setValues] = useState<Record<string, string>>({});
  if (!shifts.data || !req.data) return <p className="px-4 text-sm text-muted-foreground">{t('common.loading')}</p>;
  const working = shifts.data.filter((s) => s.isActive && !s.isOff);
  const current = (code: string) =>
    values[code] ?? String(req.data.items.find((i) => i.shiftCode === code && !i.category)?.minStaff ?? 0);
  return (
    <form
      className="space-y-3 px-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        const kept = req.data.items.filter((i) => i.category);
        const items = [
          ...kept,
          ...working.map((s) => ({ shiftCode: s.code, category: null, minStaff: Number(current(s.code)) || 0 })).filter((i) => i.minStaff > 0),
        ];
        void run(() => setHrRosterRequirements({ departmentId, items }), t('hr.requirements.saved')).then((r) => r && onDone());
      }}
    >
      {working.map((s) => (
        <label key={s.code} className="flex items-center justify-between gap-3 text-sm">
          <span>
            <span className="font-mono font-semibold">{s.code}</span> {s.name} ({s.start}–{s.end})
          </span>
          <Input
            className="h-11 w-24"
            type="number"
            min={0}
            max={100}
            value={current(s.code)}
            onChange={(e) => setValues((v) => ({ ...v, [s.code]: e.target.value }))}
          />
        </label>
      ))}
      <Button type="submit" className="min-h-11 w-full" disabled={busy}>
        {t('common.save')}
      </Button>
    </form>
  );
}
