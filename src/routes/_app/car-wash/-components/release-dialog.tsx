import { useMutation } from "convex/react";
import { Star } from "lucide-react";
import { useState } from "react";
import TextField from "@/components/form/text-field.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel";
import { useMoney } from "@/hooks/use-money.ts";
import { runAction } from "@/lib/run-action.ts";
import { cn } from "@/lib/utils.ts";

export default function ReleaseDialog({
  job,
  onClose,
  onReleased,
}: {
  job: Doc<"washJobs">;
  onClose: () => void;
  onReleased: () => void;
}) {
  const release = useMutation(api.washes.jobs.release);
  const money = useMoney();
  const [collectedByName, setName] = useState(job.customerName);
  const [rating, setRating] = useState<number>();
  const [ratingComment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const balance = job.totalCents - job.paidCents;
  const blocked = balance > 0 && !job.creditReason;

  const submit = async () => {
    setBusy(true);
    const ok = await runAction(
      () =>
        release({ jobId: job._id, collectedByName, rating, ratingComment: ratingComment || undefined }),
      `${job.plate} released`,
      "Could not release the vehicle",
    );
    setBusy(false);
    if (ok) onReleased();
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-heading">Release {job.plate}</DialogTitle>
          <DialogDescription>
            {blocked
              ? `${money(balance)} is still due. Take payment or have credit authorised first.`
              : balance > 0
                ? `${money(balance)} leaves on credit, authorised by ${job.creditByName}.`
                : "Paid in full. The receipt opens after release."}
          </DialogDescription>
        </DialogHeader>
        {blocked ? null : (
          <div className="space-y-4">
            <TextField
              label="Collected by"
              name="collected-by"
              value={collectedByName}
              onChange={(e) => setName(e.target.value)}
            />
            <div className="space-y-1">
              <p className="text-sm font-medium">Customer's rating (optional)</p>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((value) => (
                  <Button
                    key={value}
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`${value} stars`}
                    aria-pressed={rating === value}
                    onClick={() => setRating(rating === value ? undefined : value)}
                  >
                    <Star className={cn("size-5", rating && value <= rating && "fill-chart-4 text-chart-4")} />
                  </Button>
                ))}
              </div>
            </div>
            <TextField
              label="Feedback (optional)"
              name="feedback"
              value={ratingComment}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button disabled={blocked || busy || !collectedByName.trim()} onClick={() => void submit()}>
            Release vehicle
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
