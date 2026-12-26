import { useConvexAuth, usePaginatedQuery } from "convex/react";
import { Pencil, UserPlus } from "lucide-react";
import { useState } from "react";
import EmployeeDialog, { type EmployeeRow, type Role } from "./employee-dialog.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";

function accessLabel(employee: EmployeeRow) {
  if (employee.status === "suspended") return { text: "Suspended", variant: "destructive" } as const;
  if (employee.hasSignedIn) return { text: "Active", variant: "secondary" } as const;
  return { text: employee.email ? "Awaiting sign-in" : "No app access", variant: "outline" } as const;
}

export default function TeamList({ roles }: { roles: Role[] }) {
  const { branchId, can } = useWorkspace();
  const { isAuthenticated } = useConvexAuth();
  const { results, status, loadMore } = usePaginatedQuery(
    api.staff.employees.list,
    isAuthenticated ? { branchId } : "skip",
    { initialNumItems: 25 },
  );
  // `null` adds a new employee, `undefined` keeps the dialog closed.
  const [editing, setEditing] = useState<EmployeeRow | null>();

  return (
    <div className="space-y-3">
      {can("staff.manage") ? (
        <div className="flex justify-end">
          <Button onClick={() => setEditing(null)}>
            <UserPlus />
            Add employee
          </Button>
        </div>
      ) : null}
      {status === "LoadingFirstPage" ? (
        <Skeleton className="h-48" />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {results.length === 0 ? (
            <li className="p-6 text-center text-muted-foreground">No employees in this branch.</li>
          ) : null}
          {results.map((employee) => {
            const access = accessLabel(employee);
            return (
              <li key={employee._id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="truncate font-medium">{employee.fullName}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {employee.number} · {employee.email ?? employee.phone ?? "No contact"}
                  </p>
                </div>
                <div className="text-sm">
                  <p>{employee.roleName}</p>
                  <p className="text-xs text-muted-foreground">
                    {[employee.branchName, employee.department].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Badge variant={access.variant}>{access.text}</Badge>
                {can("staff.manage") && employee.manageable ? (
                  <Button variant="ghost" size="icon" aria-label={`Edit ${employee.fullName}`} onClick={() => setEditing(employee)}>
                    <Pencil />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {status === "CanLoadMore" ? (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => loadMore(25)}>
            Load more
          </Button>
        </div>
      ) : null}
      <EmployeeDialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
        employee={editing ?? undefined}
        roles={roles}
      />
    </div>
  );
}
