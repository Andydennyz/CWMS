import { Link, useLocation } from "@tanstack/react-router";
import { useWorkspace } from "./workspace-context.ts";
import BrandMark from "@/components/brand-mark.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar.tsx";
import { visibleNav } from "@/lib/nav.ts";

export default function AppSidebar() {
  const { business, permissions, roleName, employee } = useWorkspace();
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-14 justify-center border-b border-sidebar-border px-3 group-data-[collapsible=icon]:px-2">
        <BrandMark name={business.name} />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1.5 px-1">
              {visibleNav(permissions).map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    isActive={
                      pathname === item.to || pathname.startsWith(`${item.to}/`)
                    }
                    tooltip={item.planned ? `${item.label} (soon)` : item.label}
                    render={
                      <Link to={item.to} onClick={() => setOpenMobile(false)} />
                    }
                    className={
                      item.planned ? "text-muted-foreground" : undefined
                    }
                  >
                    <item.icon />
                    <span>{item.label}</span>
                    {item.planned ? (
                      <span className="ml-auto font-mono text-[10px] uppercase opacity-60">
                        soon
                      </span>
                    ) : null}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t group-data-[collapsible=icon]:hidden">
        <div className="px-2 py-1">
          <p className="truncate text-sm font-medium">{employee.fullName}</p>
          <p className="truncate font-mono text-xs text-muted-foreground">
            {roleName}
          </p>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
