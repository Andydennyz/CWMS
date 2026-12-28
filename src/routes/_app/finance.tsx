import { createFileRoute } from "@tanstack/react-router";
import FinancePage from "./finance/-components/finance-page.tsx";

export const Route = createFileRoute("/_app/finance")({
  head: () => ({ meta: [{ title: "Finance" }] }),
  component: FinancePage,
});
