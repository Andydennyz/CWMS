import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card.tsx";

export default function StatCard({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note: string;
}) {
  return (
    <Card className="stat-card overview-panel relative overflow-hidden rounded-2xl">
      <div className="absolute inset-x-0 top-0 h-px bg-linear-to-r from-chart-1 via-chart-2 to-transparent opacity-80" />
      <CardContent className="relative space-y-2 px-5 py-2">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {label}
        </p>
        <p className="font-heading text-3xl font-semibold break-words tabular-nums md:text-4xl">
          {value}
        </p>
        <p className="text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}
