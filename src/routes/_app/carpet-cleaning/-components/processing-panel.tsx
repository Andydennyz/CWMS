import { useMutation, usePaginatedQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  CARPET_QUALITY_CHECKS,
  DEFAULT_CARPET_STAGES,
  type CarpetQualityChecklist,
  type CarpetQualityResult,
} from "@/convex/shared/carpetWorkflow.ts";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import { errorMessage } from "@/lib/errors.ts";
import { formatDateTime } from "@/lib/format.ts";

type Stage = { key: string; name: string };
type ProcessingCarpet = Doc<"carpets"> & {
  order: Doc<"carpetOrders"> | null;
};
type DraftChecklist = Record<
  keyof CarpetQualityChecklist,
  CarpetQualityResult | ""
>;

const EMPTY_CHECKLIST: DraftChecklist = {
  cleanliness: "",
  stains: "",
  dryness: "",
  odor: "",
  edges: "",
};

function isQualityResult(value: string): value is CarpetQualityResult {
  return value === "pass" || value === "fail" || value === "not_applicable";
}

function statusLabel(status: CarpetQualityResult) {
  return status === "not_applicable" ? "N/A" : status.replace("_", " ");
}

function selectClass() {
  return "h-10 w-full rounded-md border bg-background px-3 text-sm";
}

export default function ProcessingPanel({
  branchId,
}: {
  branchId: Id<"branches"> | undefined;
}) {
  const { can } = useWorkspace();
  const configuration = useAuthedQuery(
    api.carpet.workflow.configuration,
    branchId ? { branchId } : "skip",
  );
  const pagination = usePaginatedQuery(
    api.carpet.workflow.list,
    branchId ? { branchId } : "skip",
    { initialNumItems: 20 },
  );
  const [stageFilter, setStageFilter] = useState("all");

  if (!branchId) {
    return (
      <p className="rounded-xl border p-5 text-sm text-muted-foreground">
        Select an active branch to view its carpet queue.
      </p>
    );
  }
  if (!configuration || pagination.status === "LoadingFirstPage") {
    return <Skeleton className="h-72" />;
  }

  const stages = configuration.stages ?? [...DEFAULT_CARPET_STAGES];
  const qualityIndex = stages.findIndex(
    (stage) => stage.key === "quality_check",
  );
  const visible = (pagination.results as ProcessingCarpet[]).filter(
    (carpet) =>
      stageFilter === "all" ||
      (carpet.stageKey ?? DEFAULT_CARPET_STAGES[0].key) === stageFilter,
  );

  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <label
          className="mb-1.5 block text-sm font-medium"
          htmlFor="carpet-stage-filter"
        >
          Filter by stage
        </label>
        <select
          id="carpet-stage-filter"
          className={selectClass()}
          value={stageFilter}
          onChange={(event) => setStageFilter(event.target.value)}
        >
          <option value="all">All stages</option>
          {stages.map((stage) => (
            <option key={stage.key} value={stage.key}>
              {stage.name}
            </option>
          ))}
        </select>
      </div>
      {visible.length === 0 ? (
        <div className="rounded-xl border p-8 text-center text-sm text-muted-foreground">
          No carpets in this stage on the loaded page.
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((carpet) => (
            <ProcessingCard
              key={carpet._id}
              carpet={carpet}
              stages={stages}
              qualityIndex={qualityIndex}
              canProcess={can("carpets.process")}
              canInspect={can("carpets.inspect")}
            />
          ))}
        </div>
      )}
      {pagination.status === "CanLoadMore" ? (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="secondary"
            onClick={() => pagination.loadMore(20)}
          >
            Load more carpets
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ProcessingCard({
  carpet,
  stages,
  qualityIndex,
  canProcess,
  canInspect,
}: {
  carpet: ProcessingCarpet;
  stages: Stage[];
  qualityIndex: number;
  canProcess: boolean;
  canInspect: boolean;
}) {
  const history = useAuthedQuery(api.carpet.workflow.history, {
    carpetId: carpet._id,
  });
  const move = useMutation(api.carpet.workflow.move);
  const [targetStageKey, setTargetStageKey] = useState("");
  const [stageNote, setStageNote] = useState("");
  const [moving, setMoving] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);
  const currentStageKey = carpet.stageKey ?? DEFAULT_CARPET_STAGES[0].key;
  const currentStage =
    stages.find((stage) => stage.key === currentStageKey)?.name ??
    carpet.stageName ??
    "Received";

  async function moveToStage() {
    if (!targetStageKey) return;
    setMoving(true);
    try {
      await move({
        carpetId: carpet._id,
        expectedStageKey: currentStageKey,
        toStageKey: targetStageKey,
        note: stageNote.trim() || undefined,
      });
      setTargetStageKey("");
      setStageNote("");
      toast.success("Carpet stage updated");
    } catch (error) {
      toast.error(errorMessage(error, "Could not update the carpet stage"));
    } finally {
      setMoving(false);
    }
  }

  return (
    <article className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono font-semibold text-primary">
            {carpet.trackingNumber}
          </p>
          <h3 className="mt-1 break-words font-medium">{carpet.description}</h3>
          <p className="text-sm text-muted-foreground">
            {carpet.order?.number ?? "Order"} ·{" "}
            {carpet.order?.customerName ?? "Customer"} · {carpet.category}
          </p>
        </div>
        <Badge variant={currentStageKey === "ready" ? "default" : "secondary"}>
          {currentStage}
        </Badge>
      </header>

      {canProcess ? (
        <div className="grid gap-3 rounded-lg bg-muted/50 p-3 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
          <label className="space-y-1.5 text-sm font-medium">
            Move to stage
            <select
              className={selectClass()}
              value={targetStageKey}
              onChange={(event) => setTargetStageKey(event.target.value)}
            >
              <option value="">Choose stage…</option>
              {stages
                .filter((stage) => stage.key !== "ready")
                .map((stage) => (
                  <option key={stage.key} value={stage.key}>
                    {stage.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            Note (optional)
            <Input
              value={stageNote}
              maxLength={500}
              onChange={(event) => setStageNote(event.target.value)}
              placeholder="Add a handoff or processing note"
            />
          </label>
          <Button
            type="button"
            disabled={
              !targetStageKey || targetStageKey === currentStageKey || moving
            }
            onClick={() => void moveToStage()}
          >
            {moving ? "Saving…" : "Update stage"}
          </Button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {canInspect ? (
          <Button
            type="button"
            variant="outline"
            disabled={currentStageKey !== "quality_check"}
            onClick={() => setInspectOpen(true)}
          >
            {currentStageKey === "quality_check"
              ? "Record quality check"
              : "Quality check at Quality Check stage"}
          </Button>
        ) : null}
        <PhotoUpload carpetId={carpet._id} canUpload={canInspect} />
      </div>

      {history ? (
        <>
          {history.photos.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {history.photos.map((photo) => (
                <figure
                  key={photo._id}
                  className="overflow-hidden rounded-lg border"
                >
                  <img
                    className="aspect-square w-full object-cover"
                    src={`/api/carpet-photos?photoId=${encodeURIComponent(photo._id)}`}
                    alt={`${photo.kind} inspection: ${photo.caption ?? carpet.description}`}
                    loading="lazy"
                  />
                  <figcaption className="p-2 text-xs">
                    <span className="font-medium capitalize">{photo.kind}</span>
                    {photo.caption ? ` · ${photo.caption}` : ""}
                    <span className="mt-1 block text-muted-foreground">
                      {photo.uploadedByName} ·{" "}
                      {formatDateTime(photo.uploadedAt)}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          <details className="rounded-lg border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">
              Activity and inspection history (
              {history.stageHistory.length + history.inspections.length})
            </summary>
            <div className="mt-3 space-y-3">
              {history.inspections.map((inspection) => (
                <div
                  key={inspection._id}
                  className="rounded-md bg-muted/50 p-3 text-sm"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">
                      Quality {inspection.result}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {inspection.inspectedByName} ·{" "}
                      {formatDateTime(inspection.inspectedAt)}
                    </span>
                  </div>
                  <p className="mt-1">
                    {CARPET_QUALITY_CHECKS.map(
                      ({ key, label }) =>
                        `${label}: ${statusLabel(inspection.checklist[key])}`,
                    ).join(" · ")}
                  </p>
                  {inspection.returnedToStageName ? (
                    <p className="mt-1 text-muted-foreground">
                      Returned to {inspection.returnedToStageName}
                    </p>
                  ) : null}
                  {inspection.note ? (
                    <p className="mt-1 text-muted-foreground">
                      {inspection.note}
                    </p>
                  ) : null}
                </div>
              ))}
              {history.stageHistory.map((entry) => (
                <div
                  key={entry._id}
                  className="rounded-md bg-muted/50 p-3 text-sm"
                >
                  <p className="font-medium">
                    {entry.fromStageName
                      ? `${entry.fromStageName} → ${entry.toStageName}`
                      : `Received · ${entry.toStageName}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {entry.changedByName} · {formatDateTime(entry.changedAt)}
                  </p>
                  {entry.note ? (
                    <p className="mt-1 text-muted-foreground">{entry.note}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </details>
        </>
      ) : null}

      <InspectionDialog
        open={inspectOpen}
        onOpenChange={setInspectOpen}
        carpetId={carpet._id}
        stages={stages}
      />
    </article>
  );
}

function PhotoUpload({
  carpetId,
  canUpload,
}: {
  carpetId: Id<"carpets">;
  canUpload: boolean;
}) {
  const generateUpload = useMutation(api.carpet.photos.generateUploadUrl);
  const attachPhoto = useMutation(api.carpet.photos.attach);
  const [kind, setKind] = useState<"before" | "after">("before");
  const [caption, setCaption] = useState("");
  const [uploading, setUploading] = useState(false);

  async function upload(file: File, input: HTMLInputElement) {
    input.value = "";
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Choose a JPEG, PNG, or WebP image");
      return;
    }
    if (file.size <= 0 || file.size > 8 * 1024 * 1024) {
      toast.error("Photo must be no larger than 8 MB");
      return;
    }
    setUploading(true);
    try {
      const { uploadUrl, uploadTicketId } = await generateUpload({ carpetId });
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) {
        throw new Error(`Photo upload failed (${response.status})`);
      }
      const payload: unknown = await response.json();
      if (
        typeof payload !== "object" ||
        payload === null ||
        !("storageId" in payload) ||
        typeof payload.storageId !== "string"
      ) {
        throw new Error("The photo upload response was invalid");
      }
      const attached = await attachPhoto({
        carpetId,
        uploadTicketId,
        storageId: payload.storageId as Id<"_storage">,
        kind,
        caption: caption.trim() || undefined,
      });
      if (!attached.ok) throw new Error(attached.message);
      setCaption("");
      toast.success("Inspection photo saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not upload the inspection photo"));
    } finally {
      setUploading(false);
    }
  }

  if (!canUpload) return null;
  return (
    <div className="grid w-full gap-2 rounded-lg border p-3 sm:w-auto sm:grid-cols-[auto_minmax(10rem,1fr)_auto] sm:items-end">
      <label className="space-y-1.5 text-sm font-medium">
        Photo type
        <select
          className={selectClass()}
          value={kind}
          disabled={uploading}
          onChange={(event) =>
            setKind(event.target.value as "before" | "after")
          }
        >
          <option value="before">Before cleaning</option>
          <option value="after">After cleaning</option>
        </select>
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        Caption (optional)
        <Input
          maxLength={200}
          value={caption}
          disabled={uploading}
          onChange={(event) => setCaption(event.target.value)}
          placeholder="Describe the condition"
        />
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        Add photo
        <Input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file, event.currentTarget);
          }}
        />
        {uploading ? (
          <span className="block text-xs text-muted-foreground">
            Uploading…
          </span>
        ) : null}
      </label>
    </div>
  );
}

function InspectionDialog({
  open,
  onOpenChange,
  carpetId,
  stages,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  carpetId: Id<"carpets">;
  stages: Stage[];
}) {
  const inspect = useMutation(api.carpet.workflow.inspect);
  const [checklist, setChecklist] = useState(EMPTY_CHECKLIST);
  const [note, setNote] = useState("");
  const [returnToStageKey, setReturnToStageKey] = useState("");
  const [saving, setSaving] = useState(false);
  const failed = Object.values(checklist).some((value) => value === "fail");
  const qualityIndex = stages.findIndex(
    (stage) => stage.key === "quality_check",
  );
  const returnStages = stages.slice(0, qualityIndex);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { cleanliness, stains, dryness, odor, edges } = checklist;
    if (
      !isQualityResult(cleanliness) ||
      !isQualityResult(stains) ||
      !isQualityResult(dryness) ||
      !isQualityResult(odor) ||
      !isQualityResult(edges)
    ) {
      toast.error("Complete each quality check");
      return;
    }
    if (failed && !returnToStageKey) {
      toast.error("Choose a stage for the failed carpet to return to");
      return;
    }
    setSaving(true);
    try {
      const result = await inspect({
        carpetId,
        checklist: { cleanliness, stains, dryness, odor, edges },
        note: note.trim() || undefined,
        returnToStageKey: failed ? returnToStageKey : undefined,
      });
      toast.success(
        result.result === "passed"
          ? "Quality checks passed; carpet is Ready"
          : `Quality failed; carpet returned to ${result.name}`,
      );
      setChecklist(EMPTY_CHECKLIST);
      setNote("");
      setReturnToStageKey("");
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error, "Could not save the quality check"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-heading">
            Carpet quality check
          </DialogTitle>
          <p className="text-sm text-muted-foreground">
            Record each result. A failed check must include a note and return
            stage; all passing or not-applicable checks move the carpet to
            Ready.
          </p>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          <div className="space-y-3">
            {CARPET_QUALITY_CHECKS.map(({ key, label }) => (
              <label
                key={key}
                className="grid items-center gap-2 sm:grid-cols-[1fr_1fr]"
              >
                <span className="text-sm font-medium">{label}</span>
                <select
                  className={selectClass()}
                  value={checklist[key]}
                  onChange={(event) =>
                    setChecklist((current) => ({
                      ...current,
                      [key]: event.target.value as CarpetQualityResult | "",
                    }))
                  }
                >
                  <option value="">Choose result…</option>
                  <option value="pass">Pass</option>
                  <option value="fail">Fail</option>
                  <option value="not_applicable">Not applicable</option>
                </select>
              </label>
            ))}
          </div>
          {failed ? (
            <label className="block space-y-1.5 text-sm font-medium">
              Return failed carpet to
              <select
                className={selectClass()}
                value={returnToStageKey}
                onChange={(event) => setReturnToStageKey(event.target.value)}
              >
                <option value="">Choose previous stage…</option>
                {returnStages.map((stage) => (
                  <option key={stage.key} value={stage.key}>
                    {stage.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="block space-y-1.5 text-sm font-medium">
            Inspection note{failed ? " (required when a check fails)" : ""}
            <Textarea
              maxLength={1000}
              rows={3}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save quality check"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
