import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArrowRight, Check, KeyRound, X } from "lucide-react";
import { useState } from "react";
import ReleaseDialog from "./release-dialog.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import SelectField from "@/components/form/select-field.tsx";
import ReasonDialog from "@/components/reason-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { advanceTarget, stageIndex, type Stage } from "@/convex/shared/carWash.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { runAction } from "@/lib/run-action.ts";
import { cn } from "@/lib/utils.ts";

type Job = FunctionReturnType<typeof api.washes.queries.get> & object;

function Progress({ stages, current }: { stages: Stage[]; current: string }) {
  const at = stageIndex(stages, current);
  return (
    <ol className="flex flex-wrap gap-1.5">
      {stages.map((stage, index) =>
        stage.enabled ? (
          <li
            key={stage.key}
            aria-current={index === at ? "step" : undefined}
            className={cn(
              "rounded-md px-2 py-1 text-xs",
              index < at && "bg-accent text-accent-foreground",
              index === at && "bg-primary font-medium text-primary-foreground",
              index > at && "bg-muted text-muted-foreground",
            )}
          >
            {stage.label}
          </li>
        ) : null,
      )}
    </ol>
  );
}

function Assignment({ job }: { job: Doc<"washJobs"> }) {
  const assign = useMutation(api.washes.jobs.assign);
  const attendants = useAuthedQuery(api.washes.queries.attendants, { branchId: job.branchId });
  const bays = useAuthedQuery(api.washes.setup.bays, { branchId: job.branchId });

  const save = (patch: { attendantId?: Id<"employees"> | null; bayId?: Id<"washBays"> | null }) =>
    void runAction(() => assign({ jobId: job._id, ...patch }), "Assignment saved", "Could not assign");

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <SelectField
        label="Attendant"
        value={job.attendantId ?? "none"}
        options={{ none: "Not assigned", ...Object.fromEntries((attendants ?? []).map((a) => [a._id, a.fullName])) }}
        onChange={(value) => save({ attendantId: attendants?.find((a) => a._id === value)?._id ?? null })}
      />
      <SelectField
        label="Washing bay"
        value={job.bayId ?? "none"}
        options={{
          none: "No bay",
          ...Object.fromEntries(
            (bays ?? [])
              .filter((b) => (!b.occupied && !b.maintenance) || b._id === job.bayId)
              .map((b) => [b._id, b.name]),
          ),
        }}
        onChange={(value) => save({ bayId: bays?.find((b) => b._id === value)?._id ?? null })}
      />
    </div>
  );
}

export default function JobWorkflow({ job, stages }: { job: Job["job"]; stages: Stage[] }) {
  const { can, employee } = useWorkspace();
  const navigate = useNavigate();
  const setStage = useMutation(api.washes.jobs.setStage);
  const inspect = useMutation(api.washes.jobs.inspect);
  const cancel = useMutation(api.washes.jobs.cancel);
  const [dialog, setDialog] = useState<"fail" | "cancel" | "release">();
  const close = () => setDialog(undefined);

  const open = job.status === "open";
  const operator = can("washes.operate");
  const target = advanceTarget(stages, job.stage);
  const mayMove = operator || (can("washes.perform") && job.attendantId === employee._id);
  const inspection = stageIndex(stages, "inspection");
  const choices = stages.filter(
    (s) =>
      s.enabled &&
      s.key !== "collected" &&
      (job.passedAt ? stageIndex(stages, s.key) > inspection : stageIndex(stages, s.key) <= inspection),
  );

  const move = (key: string) =>
    void runAction(() => setStage({ jobId: job._id, stage: key }), "Stage updated", "Could not move the job");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-heading">Progress</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Progress stages={stages} current={job.stage} />
        {job.status === "cancelled" ? (
          <p className="text-sm text-destructive">Cancelled: {job.cancelReason}</p>
        ) : null}
        {job.inspectionNotes ? (
          <p className="text-sm text-muted-foreground">
            Inspection note from {job.inspectedByName}: {job.inspectionNotes}
          </p>
        ) : null}
        {open && operator && !job.passedAt ? <Assignment job={job} /> : null}
        {open ? (
          <div className="flex flex-wrap items-end gap-2">
            {job.stage === "inspection" && can("washes.inspect") ? (
              <>
                <Button
                  onClick={() =>
                    void runAction(
                      () => inspect({ jobId: job._id, passed: true }),
                      "Inspection passed",
                      "Could not record the inspection",
                    )
                  }
                >
                  <Check />
                  Pass inspection
                </Button>
                <Button variant="secondary" onClick={() => setDialog("fail")}>
                  <X />
                  Fail, send back
                </Button>
              </>
            ) : null}
            {target && mayMove ? (
              <Button onClick={() => move(target.key)}>
                Move to {target.label}
                <ArrowRight />
              </Button>
            ) : null}
            {job.passedAt && can("payments.record") ? (
              <Button onClick={() => setDialog("release")}>
                <KeyRound />
                Release vehicle
              </Button>
            ) : null}
            {operator ? (
              <>
                <SelectField
                  label="Set stage"
                  hideLabel
                  className="w-44"
                  value={job.stage}
                  options={Object.fromEntries(choices.map((s) => [s.key, s.label]))}
                  onChange={move}
                />
                <Button variant="ghost" className="ml-auto text-destructive" onClick={() => setDialog("cancel")}>
                  Cancel job
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </CardContent>
      {dialog === "fail" ? (
        <ReasonDialog
          title="Send back for rework"
          description="Say what needs fixing. The vehicle returns to washing."
          confirmLabel="Send back"
          onClose={close}
          onConfirm={(notes) =>
            runAction(
              () => inspect({ jobId: job._id, passed: false, notes }),
              "Sent back to washing",
              "Could not record the inspection",
            )
          }
        />
      ) : null}
      {dialog === "cancel" ? (
        <ReasonDialog
          title={`Cancel ${job.number}`}
          description="The job stays on record as cancelled."
          confirmLabel="Cancel job"
          destructive
          onClose={close}
          onConfirm={(reason) =>
            runAction(() => cancel({ jobId: job._id, reason }), "Job cancelled", "Could not cancel")
          }
        />
      ) : null}
      {dialog === "release" ? (
        <ReleaseDialog
          job={job}
          onClose={close}
          onReleased={() => void navigate({ to: "/receipt/$jobId", params: { jobId: job._id } })}
        />
      ) : null}
    </Card>
  );
}
