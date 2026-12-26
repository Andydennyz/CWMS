import { Droplets } from "lucide-react";
import { site } from "@/lib/site.ts";
import { cn } from "@/lib/utils.ts";

export default function BrandMark({
  name = site.name,
  className,
}: {
  name?: string;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-chart-1 to-chart-2 text-white shadow-sm">
        <Droplets className="size-4" />
      </span>
      <span className="truncate font-heading text-base font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
        {name}
      </span>
    </span>
  );
}
