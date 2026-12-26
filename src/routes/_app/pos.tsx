import { createFileRoute } from "@tanstack/react-router";
import { ReceiptText } from "lucide-react";
import PlannedModule from "@/components/app/planned-module.tsx";

export const Route = createFileRoute("/_app/pos")({
  head: () => ({ meta: [{ title: "POS & Billing" }] }),
  component: () => (
    <PlannedModule
      title="POS & Billing"
      icon={ReceiptText}
      summary="Sales, invoices and payments for both divisions."
      features={["Fast checkout", "Split and partial payments", "M-Pesa STK Push", "Invoices and credit notes", "A4 and 80mm receipts", "Cashier shifts"]}
    />
  ),
});
