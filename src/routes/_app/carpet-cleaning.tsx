import { createFileRoute } from "@tanstack/react-router";
import { Layers } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/carpet-cleaning")({
  head: () => ({ meta: [{ title: "Carpet Cleaning" }] }),
  component: () => (
    <PlannedModule
      title="Carpet Cleaning"
      icon={Layers}
      summary="Every carpet tracked from pickup to delivery."
      features={["Orders and QR tags", "Measurements and pricing", "Inspection photos", "Customer quote approval", "Processing stages", "Quality control"]}
    />
  ),
});
