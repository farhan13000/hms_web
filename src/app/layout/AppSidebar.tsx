import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router';
import { useAuthStore } from '@/auth/store';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { domainText, visibleMenu } from './menu';

export function AppSidebar() {
  const { t } = useTranslation();
  const permissions = useAuthStore((s) => s.user?.permissions ?? []);
  const groups = visibleMenu(permissions);
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon" aria-label={t('shell.mainMenu')}>
      <SidebarHeader>
        <div className="flex h-10 items-center gap-2 px-1 font-semibold text-access">
          <img src="/favicon.svg" alt="" className="size-7 shrink-0" />
          <span className="truncate group-data-[collapsible=icon]:hidden">{t('app.name')}</span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group) => (
          <SidebarGroup key={group.key}>
            <SidebarGroupLabel>{t(group.labelKey)}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const active = item.path === '/' ? pathname === '/' : pathname.startsWith(item.path);
                  return (
                    <SidebarMenuItem key={item.key}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={t(item.labelKey)}
                        className="min-h-11"
                      >
                        <NavLink
                          to={item.path}
                          end={item.path === '/'}
                          onClick={() => isMobile && setOpenMobile(false)}
                        >
                          <item.icon className={cn(domainText[item.domain])} aria-hidden />
                          <span>{t(item.labelKey)}</span>
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
