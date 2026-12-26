import { Badge } from "@/components/ui/badge.tsx";
import { stageLabel, type Stage } from "@/convex/shared/carWash.ts";
import { cn } from "@/lib/utils.ts";

const TONES: Record<string, string> = {
  washing: "bg-primary/15 text-foreground",
  detailing: "bg-primary/15 text-foreground",
  inspection: "bg-chart-4/20 text-foreground",
  ready: "bg-chart-3/25 text-foreground",
  completed: "bg-chart-3/25 text-foreground",
};

export default function StageBadge({ stages, stage }: { stages: Stage[]; stage: string }) {
  return (
    <Badge variant="secondary" className={cn(TONES[stage])}>
      {stageLabel(stages, stage)}
    </Badge>
  );
}
