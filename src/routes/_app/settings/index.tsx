/* eslint-disable react-refresh/only-export-components */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import AuditPanel from "./-components/audit-panel.tsx";
import BranchesPanel from "./-components/branches-panel.tsx";
import BusinessPanel from "./-components/business-panel.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PageHeader from "@/components/page-header.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import type { Permission } from "@/convex/shared/permissions.ts";

export const Route = createFileRoute("/_app/settings/")({
  validateSearch: z.object({
    tab: z.enum(["business", "branches", "audit"]).optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Settings" }] }),
  component: () => (
    <RequirePermission anyOf={["settings.manage", "branches.manage", "audit.view"]}>
      <SettingsPage />
    </RequirePermission>
  ),
});

const TABS = [
  { value: "business", label: "Business", permission: "settings.manage", Panel: BusinessPanel },
  { value: "branches", label: "Branches", permission: "branches.manage", Panel: BranchesPanel },
  { value: "audit", label: "Audit log", permission: "audit.view", Panel: AuditPanel },
] as const satisfies ReadonlyArray<{ permission: Permission; value: string; label: string; Panel: unknown }>;

function SettingsPage() {
  const { can } = useWorkspace();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const allowed = TABS.filter((t) => can(t.permission));
  const current = allowed.find((t) => t.value === tab) ?? allowed[0];

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Administration" title="Settings" />
      <Tabs
        value={current?.value}
        onValueChange={(value) =>
          void navigate({ search: { tab: allowed.find((t) => t.value === value)?.value } })
        }
      >
        <TabsList>
          {allowed.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {allowed.map(({ value, Panel }) => (
          <TabsContent key={value} value={value} className="pt-3">
            <Panel />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
