import { FileQuestion } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { EmptyState } from '@/components/hms/EmptyState';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div>
        <h1 className="sr-only">{t('notFound.title')}</h1>
        <EmptyState
          icon={FileQuestion}
          title={t('notFound.title')}
          description={t('notFound.text')}
          action={
            <Button asChild className="min-h-11">
              <Link to="/">{t('notFound.home')}</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
