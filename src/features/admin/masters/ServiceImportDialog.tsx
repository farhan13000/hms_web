import { useQueryClient } from '@tanstack/react-query';
import { Download, FileUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListDepartmentOptions } from '@/api/generated/masters-departments/masters-departments';
import {
  createService,
  useListServiceCategoryOptions,
} from '@/api/generated/masters-services/masters-services';
import { isNetworkError, problemOf } from '@/api/problem';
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
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { csvRecords } from '@/lib/csv';
import { invalidateMasters } from './cache';
import {
  buildImportRows,
  MAX_IMPORT_ROWS,
  missingHeaders,
  OPTIONAL_HEADERS,
  REQUIRED_HEADERS,
  type ImportRow,
} from './serviceImport';

const TEMPLATE =
  'code,name,category,department,rate,gst,hsn_sac\r\n' +
  'LAB-CBC,Complete blood count (CBC),LAB,PATH,300,0,\r\n' +
  'MISC-TV,Television in room (per day),MISC,,200,18,999311\r\n';
const TEMPLATE_HREF = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;

type Result = { status: 'created' } | { status: 'failed'; message: string };
type Stage = 'pick' | 'preview' | 'importing' | 'done';

/**
 * Bulk add services from a CSV file: pick a file, see every row checked (nothing is saved yet), then the good rows
 * are created one by one through the normal create endpoint, so the API applies all its usual checks.
 */
export function ServiceImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl">
        {open && <ImportFlow onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ImportFlow({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const categories = useListServiceCategoryOptions({ limit: 50 });
  const departments = useListDepartmentOptions({ limit: 50 });
  const [stage, setStage] = useState<Stage>('pick');
  const [fileError, setFileError] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [results, setResults] = useState<Record<number, Result>>({});
  const stop = useRef(false);
  // closing the dialog stops an import that is still running
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );

  const valid = rows.filter((r) => r.body);
  const done = Object.values(results);
  const created = done.filter((r) => r.status === 'created').length;
  const failed = done.length - created;
  const optionsReady = !!categories.data && !!departments.data;

  const readFile = async (file: File | undefined) => {
    setFileError(null);
    if (!file) return;
    const { headers, records } = csvRecords(await file.text());
    const missing = missingHeaders(headers);
    if (missing.length)
      return setFileError(t('import.errors.missingColumns', { columns: missing.join(', ') }));
    if (records.length === 0) return setFileError(t('import.errors.empty'));
    if (records.length > MAX_IMPORT_ROWS)
      return setFileError(t('import.errors.tooMany', { max: MAX_IMPORT_ROWS }));
    setRows(buildImportRows(records, categories.data ?? [], departments.data ?? []));
    setStage('preview');
  };

  const run = async () => {
    stop.current = false;
    setStage('importing');
    for (const row of valid) {
      if (stop.current) break;
      let result: Result;
      try {
        await createService(row.body!);
        result = { status: 'created' };
      } catch (error) {
        const problem = problemOf(error);
        result = {
          status: 'failed',
          message:
            problem?.code === 'CODE_EXISTS'
              ? t('masters.errors.codeExists')
              : isNetworkError(error)
                ? t('errors.network')
                : (problem?.detail ?? t('errors.generic')),
        };
      }
      setResults((prev) => ({ ...prev, [row.line]: result }));
    }
    await invalidateMasters(queryClient);
    setStage('done');
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('import.title')}</DialogTitle>
        <DialogDescription>{t('import.text')}</DialogDescription>
      </DialogHeader>

      {stage === 'pick' && (
        <div className="space-y-4">
          <div className="rounded-md bg-muted p-3 text-sm">
            <p>
              {t('import.columns')} <span className="font-mono">{REQUIRED_HEADERS.join(', ')}</span>
            </p>
            <p>
              {t('import.optionalColumns')} <span className="font-mono">{OPTIONAL_HEADERS.join(', ')}</span>
            </p>
            <p className="mt-1 text-muted-foreground">{t('import.columnsHint')}</p>
          </div>
          <Button asChild variant="outline" className="min-h-11">
            <a href={TEMPLATE_HREF} download="services-template.csv">
              <Download aria-hidden />
              {t('import.template')}
            </a>
          </Button>
          <Field data-invalid={!!fileError}>
            <FieldLabel htmlFor="import-file">{t('import.file')}</FieldLabel>
            <Input
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              className="h-11"
              disabled={!optionsReady}
              onChange={(e) => void readFile(e.target.files?.[0])}
            />
            {fileError ? (
              <p role="alert" className="text-sm text-destructive">
                {fileError}
              </p>
            ) : (
              <FieldDescription>{t('import.fileHint', { max: MAX_IMPORT_ROWS })}</FieldDescription>
            )}
          </Field>
        </div>
      )}

      {stage !== 'pick' && (
        <div className="space-y-3">
          <p className="text-sm" aria-live="polite">
            {stage === 'preview'
              ? t('import.summary', { valid: valid.length, invalid: rows.length - valid.length })
              : t('import.progress', { done: done.length, total: valid.length, created, failed })}
          </p>
          <div className="max-h-[50svh] overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left">
                <tr>
                  <th className="p-2">{t('import.line')}</th>
                  <th className="p-2">{t('masters.common.code')}</th>
                  <th className="p-2">{t('masters.common.name')}</th>
                  <th className="p-2">{t('import.result')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const result = results[row.line];
                  return (
                    <tr key={row.line} className="border-t align-top">
                      <td className="p-2 tabular-nums">{row.line}</td>
                      <td className="p-2 font-mono">{row.code}</td>
                      <td className="p-2">{row.name}</td>
                      <td className="p-2">
                        {row.errors.length > 0 ? (
                          <ul className="space-y-0.5 text-destructive">
                            {row.errors.map((e) => (
                              <li key={e.key}>{t(e.key, { value: e.value })}</li>
                            ))}
                          </ul>
                        ) : result?.status === 'created' ? (
                          <StatusBadge tone="success">{t('import.created')}</StatusBadge>
                        ) : result?.status === 'failed' ? (
                          <span className="text-destructive">{result.message}</span>
                        ) : (
                          <StatusBadge tone="info">{t('import.ready')}</StatusBadge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DialogFooter>
        {stage === 'preview' && (
          <>
            <Button variant="outline" className="min-h-11" onClick={() => setStage('pick')}>
              {t('import.otherFile')}
            </Button>
            <Button className="min-h-11" disabled={valid.length === 0} onClick={() => void run()}>
              <FileUp aria-hidden />
              {t('import.submit', { count: valid.length })}
            </Button>
          </>
        )}
        {stage === 'importing' && (
          <Button variant="outline" className="min-h-11" onClick={() => (stop.current = true)}>
            {t('import.stop')}
          </Button>
        )}
        {(stage === 'pick' || stage === 'done') && (
          <Button variant={stage === 'done' ? 'default' : 'outline'} className="min-h-11" onClick={onClose}>
            {stage === 'done' ? t('common.done') : t('common.cancel')}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
