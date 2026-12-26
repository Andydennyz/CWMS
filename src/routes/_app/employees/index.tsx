import { createFileRoute } from "@tanstack/react-router";
import RolesPanel from "./-components/roles-panel.tsx";
import TeamList from "./-components/team-list.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PageHeader from "@/components/page-header.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { api } from "@/convex/_generated/api.js";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";

export const Route = createFileRoute("/_app/employees/")({
  head: () => ({ meta: [{ title: "Employees" }] }),
  component: () => (
    <RequirePermission anyOf={["staff.view", "roles.manage"]}>
      <EmployeesPage />
    </RequirePermission>
  ),
});

function EmployeesPage() {
  const { can } = useWorkspace();
  const roles = useAuthedQuery(api.staff.roles.list, {});

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Staff" title="Employees" description="Who works here and what each person can do." />
      {roles === undefined ? (
        <Skeleton className="h-64" />
      ) : (
        <Tabs defaultValue={can("staff.view") ? "team" : "roles"}>
          <TabsList>
            {can("staff.view") ? <TabsTrigger value="team">Team</TabsTrigger> : null}
            <TabsTrigger value="roles">Roles and permissions</TabsTrigger>
          </TabsList>
          {can("staff.view") ? (
            <TabsContent value="team" className="pt-3">
              <TeamList roles={roles} />
            </TabsContent>
          ) : null}
          <TabsContent value="roles" className="pt-3">
            <RolesPanel roles={roles} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
