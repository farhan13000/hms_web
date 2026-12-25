import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lookupAsset } from '@/api/generated/assets/assets';
import type { AssetSummary } from '@/api/generated/model';
import { PageHeader } from '@/components/hms/PageHeader';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { Button } from '@/components/ui/button';
import { AssetBadge, AssetsTabs } from './shared';
import { RaiseDialog } from './AssetPage';
import { assetErrorText } from './utils';

/**
 * /assets/report: for ward and OT staff. Scan the QR label on the device (or type its tag), say what is wrong.
 * Biomedical engineering sees it on the tickets board at once.
 */
export function ReportPage() {
  const { t } = useTranslation();
  const [found, setFound] = useState<AssetSummary | null>(null);
  const [state, setState] = useState<ScanState>(null);
  const [raising, setRaising] = useState(false);
  const onScan = async (code: string) => {
    // the QR holds the tag (it may be a URL ending in the tag)
    const tag = code.trim().split('/').pop()!.toUpperCase();
    if (!tag) return;
    try {
      const a = await lookupAsset({ tag });
      setFound(a);
      setState({ tone: 'ok', message: `${a.tag} · ${a.name}` });
    } catch (err) {
      setFound(null);
      setState({ tone: 'error', message: assetErrorText(t, err) });
    }
  };
  return (
    <div>
      <PageHeader title={t('assets.report.page')} description={t('assets.report.text')} />
      <AssetsTabs />
      <div className="max-w-md space-y-4">
        <ScanInput label={t('assets.report.scan')} placeholder="BME-…" autoFocus onScan={(c) => void onScan(c)} state={state} />
        {found && (
          <div className="rounded-md border p-4">
            <p className="font-medium">{found.name}</p>
            <p className="text-sm text-muted-foreground">{[found.tag, found.location, found.serialNo && `S/N ${found.serialNo}`].filter(Boolean).join(' · ')}</p>
            <div className="mt-2 flex gap-2">
              <AssetBadge value={found.status} />
              <AssetBadge value={found.criticality} group="criticality" />
            </div>
            <Button className="mt-3 min-h-11" onClick={() => setRaising(true)}>
              {t('assets.report.raise')}
            </Button>
          </div>
        )}
      </div>
      {raising && found && (
        <RaiseDialog
          asset={found}
          onClose={() => setRaising(false)}
          onDone={() => {
            setFound(null);
            setState(null);
          }}
        />
      )}
    </div>
  );
}
