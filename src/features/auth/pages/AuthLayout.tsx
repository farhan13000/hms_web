import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageToggle } from '@/components/hms/LanguageToggle';
import { useHospitalName } from '@/app/layout/hospital';

/** Centered card pages (login, change password) with the app name and the language switch. */
export function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const hospitalName = useHospitalName();
  return (
    <main className="flex min-h-svh flex-col bg-muted/40">
      <header className="flex items-center justify-between px-4 py-3 sm:px-6">
        <span className="flex items-center gap-2 text-lg font-semibold text-access">
          <img src="/favicon.svg" alt="" className="size-7" />
          {hospitalName ?? t('app.name')}
        </span>
        <LanguageToggle />
      </header>
      <section className="flex flex-1 items-center justify-center p-4">{children}</section>
    </main>
  );
}
