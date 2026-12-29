import { useEffect, useMemo, useState, type ReactNode } from "react";
import AppSidebar from "./app-sidebar.tsx";
import AppTopbar from "./app-topbar.tsx";
import SubscriptionRenewal from "./subscription-renewal.tsx";
import {
  WorkspaceContext,
  type ActiveSession,
  type Workspace,
} from "./workspace-context.ts";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar.tsx";
import type { Id } from "@/convex/_generated/dataModel";

const BRANCH_KEY = "washworks.branch";

export default function AppShell({
  session,
  children,
}: {
  session: ActiveSession;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState<string>();
  const [now, setNow] = useState<number>();
  const canAll = session.permissions.includes("branches.all");
  const subscriptionExpiry =
    session.subscription?.paidUntilAt ?? session.subscription?.trialEndsAt;
  const daysUntilExpiry =
    subscriptionExpiry === undefined || now === undefined
      ? undefined
      : Math.ceil((subscriptionExpiry - now) / (24 * 60 * 60 * 1000));

  // Browser preferences are read after hydration so server and client HTML match.
  /* eslint-disable react-hooks/set-state-in-effect -- see the note above */
  useEffect(() => {
    if (document.cookie.includes("sidebar_state=false")) setOpen(false);
    setSelected(localStorage.getItem(BRANCH_KEY) ?? undefined);
    setNow(Date.now());
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const workspace = useMemo<Workspace>(() => {
    const branch = session.branches.find((b) => b._id === selected);
    return {
      ...session,
      branchId: canAll ? branch?._id : session.employee.branchId,
      setBranchId: (id: Id<"branches"> | undefined) => {
        if (id) localStorage.setItem(BRANCH_KEY, id);
        else localStorage.removeItem(BRANCH_KEY);
        setSelected(id);
      },
      can: (permission) => session.permissions.includes(permission),
    };
  }, [session, selected, canAll]);

  return (
    <WorkspaceContext value={workspace}>
      <SidebarProvider open={open} onOpenChange={setOpen}>
        <AppSidebar />
        <SidebarInset className="min-w-0">
          <AppTopbar />
          {daysUntilExpiry !== undefined &&
          daysUntilExpiry >= 0 &&
          daysUntilExpiry <= 5 ? (
            <div className="mx-4 mt-4 md:mx-8 xl:mx-10">
              {session.subscription?.canRenew ? (
                <SubscriptionRenewal compact />
              ) : (
                <p className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-sm">
                  {session.subscription?.paidUntilAt
                    ? "Workspace subscription"
                    : "Workspace trial"}{" "}
                  ends in {daysUntilExpiry} day
                  {daysUntilExpiry === 1 ? "" : "s"}. Ask your Super
                  Administrator to renew it.
                </p>
              )}
            </div>
          ) : null}
          <div className="app-content-enter mx-auto w-full max-w-[1600px] p-4 md:p-8 xl:px-10">
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </WorkspaceContext>
  );
}
