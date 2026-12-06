import { ShieldX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { EmptyState } from '@/components/hms/EmptyState';
import { Button } from '@/components/ui/button';

/** 403: signed in, but this page needs a permission the user does not have. */
export function ForbiddenPage() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div>
        <h1 className="sr-only">{t('forbidden.title')}</h1>
        <EmptyState
          icon={ShieldX}
          title={t('forbidden.title')}
          description={t('forbidden.text')}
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
