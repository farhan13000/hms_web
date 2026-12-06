import { useTranslation } from 'react-i18next';

/** While the app checks for an existing sign-in on load (usually well under a second). */
export function SplashScreen() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-svh items-center justify-center gap-3 text-muted-foreground" role="status">
      <img src="/favicon.svg" alt="" className="size-8 animate-pulse" />
      <span>{t('common.loading')}</span>
    </div>
  );
}
