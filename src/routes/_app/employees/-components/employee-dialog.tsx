import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors.ts";

export type EmployeeRow = FunctionReturnType<typeof api.staff.employees.list>["page"][number];
export type Role = FunctionReturnType<typeof api.staff.roles.list>[number];

const schema = z.object({
  fullName: z.string().trim().min(1, "Enter a name"),
  email: z.union([z.literal(""), z.email("Enter a valid email")]),
  phone: z.string(),
  roleId: z.string().min(1, "Choose a role"),
  branchId: z.string().min(1, "Choose a branch"),
  department: z.string(),
  employmentDate: z.string(),
  status: z.enum(["active", "suspended"]),
});

type Values = z.infer<typeof schema>;
type SelectName = "roleId" | "branchId" | "department" | "status";

function EmployeeForm({
  employee,
  roles,
  onDone,
}: {
  employee?: EmployeeRow;
  roles: Role[];
  onDone: () => void;
}) {
  const { branches, business, branchId } = useWorkspace();
  const create = useMutation(api.staff.employees.create);
  const update = useMutation(api.staff.employees.update);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: employee?.fullName ?? "",
      email: employee?.email ?? "",
      phone: employee?.phone ?? "",
      roleId: employee?.roleId ?? "",
      branchId: employee?.branchId ?? branchId ?? branches[0]?._id ?? "",
      department: employee?.department ?? "none",
      employmentDate: employee?.employmentDate ?? "",
      status: employee?.status ?? "active",
    },
  });

  const roleOptions = Object.fromEntries(
    roles.filter((r) => r.assignable).map((r) => [r._id, r.name]),
  );
  const branchOptions = Object.fromEntries(branches.map((b) => [b._id, b.name]));
  const departmentOptions = {
    none: "No department",
    ...Object.fromEntries(business.departments.map((d) => [d, d])),
  };

  const submit = handleSubmit(async (values) => {
    const payload = {
      ...values,
      roleId: values.roleId as Id<"roles">,
      branchId: values.branchId as Id<"branches">,
      department: values.department === "none" ? undefined : values.department,
    };
    try {
      if (employee) await update({ employeeId: employee._id, employee: payload });
      else await create({ employee: payload });
      toast.success(employee ? "Employee updated" : "Employee added");
      onDone();
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the employee"));
    }
  });

  const select = (name: SelectName, label: string, options: Record<string, string>, disabled?: boolean) => (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <SelectField label={label} value={field.value} onChange={field.onChange} options={options} disabled={disabled} error={errors[name]?.message} />
      )}
    />
  );

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Full name" placeholder="James Otieno" error={errors.fullName?.message} {...register("fullName")} />
        <TextField label="Phone" type="tel" placeholder="0712 345 678" {...register("phone")} />
        <TextField label="Sign-in email" type="email" placeholder="james@example.com" disabled={employee?.hasSignedIn} error={errors.email?.message} {...register("email")} />
        <TextField label="Employment date" type="date" {...register("employmentDate")} />
        {select("roleId", "Role", roleOptions, employee?.isSelf)}
        {select("branchId", "Branch", branchOptions, employee?.isSelf)}
        {select("department", "Department", departmentOptions)}
        {select("status", "Employment status", { active: "Active", suspended: "Suspended" }, employee?.isSelf)}
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? <Spinner /> : null}
          {employee ? "Save changes" : "Add employee"}
        </Button>
      </div>
    </form>
  );
}

export default function EmployeeDialog({
  open,
  onOpenChange,
  employee,
  roles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee?: EmployeeRow;
  roles: Role[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading">
            {employee ? `Edit ${employee.fullName}` : "Add employee"}
          </DialogTitle>
          <DialogDescription>
            No email is sent. To give them access, enter their email and ask them to sign in to
            this app with it.
          </DialogDescription>
        </DialogHeader>
        <EmployeeForm employee={employee} roles={roles} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
