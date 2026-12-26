import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { errorMessage } from "@/lib/errors.ts";

type Branch = FunctionReturnType<typeof api.admin.branches.list>[number];

const schema = z.object({
  name: z.string().trim().min(1, "Enter a name"),
  code: z.string().trim().min(1, "Enter a code").max(8, "Up to 8 characters"),
  address: z.string(),
  phone: z.string(),
  managerId: z.string(),
  active: z.boolean(),
});

function BranchForm({ branch, onDone }: { branch?: Branch; onDone: () => void }) {
  const save = useMutation(api.admin.branches.save);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: branch?.name ?? "",
      code: branch?.code ?? "",
      address: branch?.address ?? "",
      phone: branch?.phone ?? "",
      managerId: branch?.managerId ?? "none",
      active: branch?.active ?? true,
    },
  });

  const submit = handleSubmit(async ({ managerId, ...values }) => {
    try {
      await save({
        ...values,
        branchId: branch?._id,
        managerId: managerId === "none" ? undefined : (managerId as Id<"employees">),
      });
      toast.success("Branch saved");
      onDone();
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the branch"));
    }
  });

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid grid-cols-[1fr_7rem] gap-4">
        <TextField label="Branch name" placeholder="Westlands" error={errors.name?.message} {...register("name")} />
        <TextField label="Code" placeholder="WEST" error={errors.code?.message} {...register("code")} />
      </div>
      <TextField label="Address" {...register("address")} />
      <TextField label="Phone" type="tel" {...register("phone")} />
      {branch ? (
        <Controller
          control={control}
          name="managerId"
          render={({ field }) => (
            <SelectField
              label="Branch manager"
              value={field.value}
              onChange={field.onChange}
              options={{ none: "No manager", ...Object.fromEntries(branch.staff.map((e) => [e._id, e.fullName])) }}
            />
          )}
        />
      ) : null}
      <Controller
        control={control}
        name="active"
        render={({ field }) => (
          <label className="flex items-center justify-between text-sm">
            Branch is open
            <Switch checked={field.value} onCheckedChange={field.onChange} />
          </label>
        )}
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          Save branch
        </Button>
      </div>
    </form>
  );
}

export default function BranchesPanel() {
  const { can, employee } = useWorkspace();
  const branches = useAuthedQuery(api.admin.branches.list, {});
  // `null` adds a new branch, `undefined` keeps the dialog closed.
  const [editing, setEditing] = useState<Branch | null>();
  if (branches === undefined) return <Skeleton className="h-48" />;

  return (
    <div className="space-y-3">
      {can("branches.all") ? (
        <div className="flex justify-end">
          <Button onClick={() => setEditing(null)}>
            <Plus />
            Add branch
          </Button>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {branches.map((branch) => (
          <div key={branch._id} className="space-y-2 rounded-xl border bg-card p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-heading font-semibold">{branch.name}</p>
                <p className="font-mono text-xs text-muted-foreground">{branch.code}</p>
              </div>
              <Badge variant={branch.active ? "secondary" : "outline"}>{branch.active ? "Open" : "Closed"}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{branch.address ?? "No address yet"}</p>
            <p className="text-sm">
              {branch.managerName ? `Manager: ${branch.managerName}` : "No manager"} · {branch.staff.length} staff
            </p>
            {can("branches.all") || branch._id === employee.branchId ? (
              <Button size="sm" variant="secondary" onClick={() => setEditing(branch)}>
                <Pencil />
                Edit
              </Button>
            ) : null}
          </div>
        ))}
      </div>
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-heading">{editing ? "Edit branch" : "Add branch"}</DialogTitle>
          </DialogHeader>
          <BranchForm branch={editing ?? undefined} onDone={() => setEditing(undefined)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
