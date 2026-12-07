import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { toast } from 'sonner';
import { LanguageToggle } from '@/components/hms/LanguageToggle';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Separator } from '@/components/ui/separator';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { AppSidebar } from './AppSidebar';
import { useHospitalName } from './hospital';
import { UserMenu } from './UserMenu';

// Wide screens start with the sidebar open; at 1366x768 and on tablets it starts as icons only.
const startOpen = () => typeof window === 'undefined' || window.innerWidth >= 1440;

/** Sidebar + top bar around every signed-in page. */
export function AppShell() {
  const { t } = useTranslation();
  const hospitalName = useHospitalName();
  return (
    <SidebarProvider defaultOpen={startOpen()}>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-2 border-b bg-background px-3 sm:px-4">
          <SidebarTrigger className="size-11" aria-label={t('shell.toggleMenu')} />
          <Separator orientation="vertical" className="h-6" />
          <span className="hidden truncate font-semibold md:inline">{hospitalName ?? t('app.fullName')}</span>
          <form
            role="search"
            className="mx-auto w-full max-w-md px-2"
            onSubmit={(e) => {
              e.preventDefault();
              toast.info(t('shell.searchSoon'));
            }}
          >
            <InputGroup className="h-11">
              <InputGroupAddon>
                <Search aria-hidden />
              </InputGroupAddon>
              <InputGroupInput type="search" aria-label={t('shell.search')} placeholder={t('shell.search')} />
            </InputGroup>
          </form>
          <div className="hidden sm:block">
            <LanguageToggle />
          </div>
          <UserMenu />
        </header>
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
