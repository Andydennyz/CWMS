import { createFileRoute } from "@tanstack/react-router";
import { ChartColumn } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/reports")({
  head: () => ({ meta: [{ title: "Reports" }] }),
  component: () => (
    <PlannedModule
      title="Reports"
      icon={ChartColumn}
      summary="Operations, customer, money, staff and stock reports."
      features={["Throughput and delays", "Customer retention", "Revenue and profit", "Staff productivity", "Stock movement", "PDF, Excel and CSV export"]}
    />
  ),
});
