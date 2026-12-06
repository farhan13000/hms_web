import { Hammer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/hms/EmptyState';
import { PageHeader } from '@/components/hms/PageHeader';

/** Placeholder for a module whose screens arrive in a later step (so menus already reflect permissions). */
export function ComingSoonPage({ labelKey }: { labelKey: string }) {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t(labelKey)} />
      <div className="rounded-lg border bg-background">
        <EmptyState icon={Hammer} title={t('comingSoon.title')} description={t('comingSoon.text')} />
      </div>
    </>
  );
}
