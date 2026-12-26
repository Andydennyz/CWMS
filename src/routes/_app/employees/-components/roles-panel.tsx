import { useMutation } from "convex/react";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import type { Role } from "./employee-dialog.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api } from "@/convex/_generated/api.js";
import { PERMISSIONS } from "@/convex/shared/permissions.ts";
import { errorMessage } from "@/lib/errors.ts";
import { cn } from "@/lib/utils.ts";

const GROUPS = [...new Set(PERMISSIONS.map((p) => p.group))];

function PermissionEditor({ role }: { role: Role }) {
  const { can, roleName } = useWorkspace();
  const save = useMutation(api.staff.roles.updatePermissions);
  const [draft, setDraft] = useState<string[]>(role.permissions);
  const editable = can("roles.manage") && !role.fullAccess && role.assignable && role.name !== roleName;
  const changed =
    draft.length !== role.permissions.length || role.permissions.some((p) => !draft.includes(p));

  const submit = async () => {
    try {
      await save({ roleId: role._id, permissions: draft });
      toast.success(`${role.name} permissions saved`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not save permissions"));
    }
  };

  return (
    <div className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-semibold">{role.name}</h2>
          <p className="text-sm text-muted-foreground">
            {role.fullAccess
              ? "Full access, including future modules."
              : editable
                ? "Tick what this role may do."
                : "You can view but not change this role."}
          </p>
        </div>
        {editable ? (
          <Button onClick={submit} disabled={!changed}>
            Save
          </Button>
        ) : null}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <fieldset key={group} className="space-y-2">
            <legend className="mb-2 font-mono text-xs text-muted-foreground uppercase">{group}</legend>
            {PERMISSIONS.filter((p) => p.group === group).map((permission) => (
              <label key={permission.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={draft.includes(permission.key)}
                  disabled={!editable || !can(permission.key)}
                  onCheckedChange={(checked) =>
                    setDraft(
                      checked
                        ? [...draft, permission.key]
                        : draft.filter((p) => p !== permission.key),
                    )
                  }
                />
                {permission.label}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </div>
  );
}

function NewRole() {
  const create = useMutation(api.staff.roles.create);
  const [name, setName] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await create({ name, permissions: [] });
      setName("");
      toast.success("Role created. Now choose its permissions.");
    } catch (error) {
      toast.error(errorMessage(error, "Could not create the role"));
    }
  };
  return (
    <form onSubmit={submit} className="flex gap-2 pt-2">
      <Input aria-label="New role name" placeholder="New role name" value={name} onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="icon" aria-label="Create role" disabled={!name.trim()}>
        <Plus />
      </Button>
    </form>
  );
}

export default function RolesPanel({ roles }: { roles: Role[] }) {
  const { can } = useWorkspace();
  const [selectedId, setSelectedId] = useState<string>();
  const selected = roles.find((r) => r._id === selectedId) ?? roles[0];

  return (
    <div className="grid items-start gap-4 md:grid-cols-[16rem_1fr]">
      <div className="space-y-1">
        {roles.map((role) => (
          <button
            key={role._id}
            type="button"
            onClick={() => setSelectedId(role._id)}
            className={cn(
              "w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted",
              role._id === selected?._id && "bg-accent text-accent-foreground hover:bg-accent",
            )}
          >
            {role.name}
          </button>
        ))}
        {can("roles.manage") ? <NewRole /> : null}
      </div>
      {selected ? (
        <PermissionEditor key={`${selected._id}:${selected.permissions.join()}`} role={selected} />
      ) : null}
    </div>
  );
}
