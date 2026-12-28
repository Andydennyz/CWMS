import { Link, useLocation } from "@tanstack/react-router";
import GlobalSearch from "./global-search.tsx";
import UserMenu from "./user-menu.tsx";
import { useWorkspace } from "./workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import ThemeToggle from "@/components/theme-toggle.tsx";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { NAV_ITEMS } from "@/lib/nav.ts";

function Crumbs() {
  const { pathname } = useLocation();
  const section = NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  );
  if (!section) return null;
  const isDetail = pathname !== section.to && pathname !== `${section.to}/`;

  return (
    <Breadcrumb className="hidden lg:block">
      <BreadcrumbList>
        {isDetail ? (
          <>
            <BreadcrumbItem>
              <BreadcrumbLink render={<Link to={section.to} />}>
                {section.label}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>
                {section.to === "/customers"
                  ? "Profile"
                  : pathname.endsWith("/check-in")
                    ? "Check in"
                    : "Job"}
              </BreadcrumbPage>
            </BreadcrumbItem>
          </>
        ) : (
          <BreadcrumbItem>
            <BreadcrumbPage>{section.label}</BreadcrumbPage>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function BranchSelector() {
  const { branches, branchId, setBranchId, can } = useWorkspace();
  if (!can("branches.all")) {
    return (
      <span className="hidden truncate font-mono text-xs text-muted-foreground sm:block">
        {branches[0]?.name}
      </span>
    );
  }
  const options: Record<string, string> = { all: "All branches" };
  for (const branch of branches) options[branch._id] = branch.name;

  return (
    <SelectField
      label="Branch"
      hideLabel
      className="w-36 sm:w-44"
      value={branchId ?? "all"}
      options={options}
      onChange={(value) =>
        setBranchId(branches.find((b) => b._id === value)?._id)
      }
    />
  );
}

export default function AppTopbar() {
  const { can } = useWorkspace();
  return (
    <header className="app-topbar sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border/70 bg-background/70 px-3 shadow-[0_8px_32px_oklch(0.04_0.02_278_/_12%)] backdrop-blur-xl md:px-6">
      <SidebarTrigger />
      <Crumbs />
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {can("customers.view") || can("washes.view") ? <GlobalSearch /> : null}
        <BranchSelector />
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}
