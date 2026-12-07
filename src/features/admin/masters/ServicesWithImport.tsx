import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { ServiceImportDialog } from './ServiceImportDialog';
import { ServicesPage } from './ServicesPage';

/** Admin > Services with the "Import from CSV" button (shown only to admin.masters.manage). */
export function ServicesWithImport() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ServicesPage
        headerActions={
          <Button variant="outline" className="min-h-11" onClick={() => setOpen(true)}>
            <FileUp aria-hidden />
            {t('import.open')}
          </Button>
        }
      />
      <ServiceImportDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
