import { createFileRoute } from "@tanstack/react-router";
import { Truck } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/logistics")({
  head: () => ({ meta: [{ title: "Logistics" }] }),
  component: () => (
    <PlannedModule
      title="Logistics"
      icon={Truck}
      summary="Pickups, deliveries, drivers and vehicles."
      features={["Dispatch board", "Driver mobile view", "Business vehicles", "Proof of pickup", "Two-sided delivery confirmation", "Route grouping"]}
    />
  ),
});
