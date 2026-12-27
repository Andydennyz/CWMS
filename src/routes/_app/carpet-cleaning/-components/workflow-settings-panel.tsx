import { useMutation } from "convex/react";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_CARPET_STAGES } from "@/convex/shared/carpetWorkflow.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { errorMessage } from "@/lib/errors.ts";

type Stage = { key: string; name: string };

export default function WorkflowSettingsPanel({
  branchId,
}: {
  branchId: Id<"branches">;
}) {
  const configuration = useAuthedQuery(api.carpet.workflow.configuration, {
    branchId,
  });
  if (!configuration) return <Skeleton className="h-64" />;
  const signature = configuration.stages
    .map((stage) => `${stage.key}:${stage.name}`)
    .join("|");
  return (
    <StageEditor
      key={`${branchId}:${signature}`}
      branchId={branchId}
      initialStages={configuration.stages}
    />
  );
}

function StageEditor({
  branchId,
  initialStages,
}: {
  branchId: Id<"branches">;
  initialStages: Stage[];
}) {
  const [stages, setStages] = useState(initialStages);
  const [saving, setSaving] = useState(false);
  const saveStages = useMutation(api.carpet.workflow.saveStages);
  const qualityIndex = stages.findIndex(
    (stage) => stage.key === "quality_check",
  );

  function moveStage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 1 || target >= qualityIndex) return;
    setStages((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function addStage() {
    const key = `custom_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
    setStages((current) => {
      const index = current.findIndex((stage) => stage.key === "quality_check");
      return [
        ...current.slice(0, index),
        { key, name: "New stage" },
        ...current.slice(index),
      ];
    });
  }

  function removeStage(key: string) {
    setStages((current) =>
      current.filter(
        (stage) =>
          stage.key !== key &&
          stage.key !== "received" &&
          stage.key !== "quality_check" &&
          stage.key !== "ready",
      ),
    );
  }

  async function save() {
    setSaving(true);
    try {
      const saved = await saveStages({ branchId, stages });
      setStages(saved);
      toast.success("Processing stages saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save processing stages"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 className="font-heading text-lg font-semibold">
          Processing stages
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Rename stages and add or reorder steps. Received stays first, Quality
          Check stays before Ready, and stages with carpets cannot be removed.
        </p>
      </div>
      <ol className="space-y-2">
        {stages.map((stage, index) => {
          const fixed =
            stage.key === "received" ||
            stage.key === "quality_check" ||
            stage.key === "ready";
          return (
            <li
              key={stage.key}
              className="flex items-center gap-2 rounded-lg border p-3"
            >
              <span className="w-7 shrink-0 text-center text-sm text-muted-foreground">
                {index + 1}
              </span>
              <Input
                aria-label={`${stage.name} stage name`}
                maxLength={40}
                value={stage.name}
                onChange={(event) =>
                  setStages((current) =>
                    current.map((item) =>
                      item.key === stage.key
                        ? { ...item, name: event.target.value }
                        : item,
                    ),
                  )
                }
              />
              <div className="flex shrink-0">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Move ${stage.name} earlier`}
                  disabled={fixed || index <= 1}
                  onClick={() => moveStage(index, -1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Move ${stage.name} later`}
                  disabled={fixed || index >= qualityIndex - 1}
                  onClick={() => moveStage(index, 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove ${stage.name}`}
                  disabled={fixed}
                  onClick={() => removeStage(stage.key)}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="secondary" onClick={addStage}>
          <Plus />
          Add stage
        </Button>
        <Button
          type="button"
          onClick={() => void save()}
          disabled={saving || stages.length < 3 || stages.length > 12}
        >
          <Save />
          Save stages
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Default steps:{" "}
        {DEFAULT_CARPET_STAGES.map((stage) => stage.name).join(" · ")}
      </p>
    </section>
  );
}
