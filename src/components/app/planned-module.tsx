import type { LucideIcon } from "lucide-react";
import PageHeader from "@/components/page-header.tsx";

export default function PlannedModule({
  title,
  icon: Icon,
  summary,
  features,
}: {
  title: string;
  icon: LucideIcon;
  summary: string;
  features: string[];
}) {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Not built yet" title={title} description={summary} />
      <div className="rounded-xl border border-dashed p-6 md:p-8">
        <Icon className="mb-4 size-6 text-muted-foreground" />
        <p className="mb-3 text-sm font-medium">This page will hold</p>
        <ul className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
          {features.map((feature) => (
            <li key={feature} className="flex gap-2">
              <span className="font-mono text-primary dark:text-chart-1">&gt;</span>
              {feature}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
