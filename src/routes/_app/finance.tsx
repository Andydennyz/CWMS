import { createFileRoute } from "@tanstack/react-router";
import { Wallet } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/finance")({
  head: () => ({ meta: [{ title: "Finance" }] }),
  component: () => (
    <PlannedModule
      title="Finance"
      icon={Wallet}
      summary="A traceable ledger for money in and out."
      features={["Expenses and approvals", "Financial ledger", "Receivables and payables", "Profit and loss", "Cash flow", "Reconciliation"]}
    />
  ),
});
