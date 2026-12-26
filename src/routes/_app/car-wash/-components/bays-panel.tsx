import { useMutation } from "convex/react";
import { Droplets, Plus } from "lucide-react";
import { useState } from "react";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import TextField from "@/components/form/text-field.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { runAction } from "@/lib/run-action.ts";

type Draft = {
  bayId?: Id<"washBays">;
  branchId: string;
  name: string;
  maintenance: boolean;
};

function BayForm({ initial, onDone }: { initial: Draft; onDone: () => void }) {
  const { branches, can } = useWorkspace();
  const save = useMutation(api.washes.setup.saveBay);
  const [draft, setDraft] = useState(initial);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const branch = branches.find((b) => b._id === draft.branchId);
    if (!branch) return;
    const ok = await runAction(
      () => save({ ...draft, branchId: branch._id }),
      "Bay saved",
      "Could not save the bay",
    );
    if (ok) onDone();
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <TextField
        label="Bay name"
        name="bay-name"
        placeholder="Bay 1"
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
      />
      {can("branches.all") && !draft.bayId ? (
        <SelectField
          label="Branch"
          value={draft.branchId}
          options={Object.fromEntries(branches.map((b) => [b._id, b.name]))}
          onChange={(branchId) => setDraft({ ...draft, branchId })}
        />
      ) : null}
      <label className="flex items-center justify-between text-sm">
        Out of service for maintenance
        <Switch
          checked={draft.maintenance}
          onCheckedChange={(maintenance) => setDraft({ ...draft, maintenance })}
        />
      </label>
      <div className="flex justify-end">
        <Button type="submit" disabled={!draft.name.trim()}>
          Save bay
        </Button>
      </div>
    </form>
  );
}

export default function BaysPanel() {
  const { branchId, branches, employee, can } = useWorkspace();
  const bays = useAuthedQuery(api.washes.setup.bays, { branchId });
  const [editing, setEditing] = useState<Draft>();
  if (!bays) return <Skeleton className="h-48" />;
  const manage = can("washes.bays");
  const names = new Map(branches.map((b) => [b._id, b.name]));
  const add = () =>
    setEditing({
      branchId: branchId ?? employee.branchId ?? branches[0]?._id ?? "",
      name: "",
      maintenance: false,
    });

  return (
    <div className="space-y-3">
      {manage ? (
        <div className="flex justify-end">
          <Button onClick={add}>
            <Plus />
            Add bay
          </Button>
        </div>
      ) : null}
      {bays.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Droplets />
            </EmptyMedia>
            <EmptyTitle>No washing bays yet</EmptyTitle>
            <EmptyDescription>
              Add your bays so two vehicles can never be given the same space.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {bays.map((bay) => (
            <div key={bay._id} className="space-y-3 rounded-xl border bg-card p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-heading font-semibold">{bay.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{names.get(bay.branchId)}</p>
                </div>
                <Badge variant={bay.occupied ? "default" : "secondary"}>
                  {bay.maintenance ? "Maintenance" : bay.occupied ? "Occupied" : "Available"}
                </Badge>
              </div>
              {manage ? (
                <Button size="sm" variant="secondary" onClick={() => setEditing({ bayId: bay._id, branchId: bay.branchId, name: bay.name, maintenance: bay.maintenance })}>
                  Edit
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-heading">{editing?.bayId ? "Edit bay" : "Add bay"}</DialogTitle>
          </DialogHeader>
          {editing ? <BayForm initial={editing} onDone={() => setEditing(undefined)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
