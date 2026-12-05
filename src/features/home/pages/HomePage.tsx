import { useTranslation } from 'react-i18next';
import { LanguageToggle } from '@/components/hms/LanguageToggle';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiStatus } from '../components/ApiStatus';

/** Placeholder page until W02 brings login and the app shell. */
export function HomePage() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-svh flex-col bg-muted/40">
      <header className="flex items-center justify-between border-b bg-background px-6 py-3">
        <span className="flex items-center gap-2 text-lg font-semibold text-access">
          <img src="/favicon.svg" alt="" className="size-7" />
          {t('app.name')}
        </span>
        <LanguageToggle />
      </header>
      <section className="flex flex-1 items-center justify-center p-6">
        <Card className="w-full max-w-xl">
          <CardHeader>
            <CardTitle>
              <h1 className="text-2xl font-semibold">{t('app.fullName')}</h1>
            </CardTitle>
            <CardDescription>{t('app.tagline')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p>{t('app.comingSoon')}</p>
            <ApiStatus />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
