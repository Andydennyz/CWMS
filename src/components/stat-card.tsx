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
    <Card className="relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-px bg-linear-to-r from-chart-1 via-chart-2 to-transparent" />
      <CardContent className="space-y-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="font-mono text-3xl font-medium break-words tabular-nums">{value}</p>
        <p className="text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}
