import { createFileRoute } from "@tanstack/react-router";
import { Package } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/inventory")({
  head: () => ({ meta: [{ title: "Inventory" }] }),
  component: () => (
    <PlannedModule
      title="Inventory"
      icon={Package}
      summary="Chemicals, supplies and retail stock."
      features={["Products and barcodes", "Stock movements", "Consumption rules", "Low-stock alerts", "Suppliers", "Purchase orders"]}
    />
  ),
});
