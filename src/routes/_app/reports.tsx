import { createFileRoute } from "@tanstack/react-router";
import ReportsPage from "./reports/-components/reports-page.tsx";

export const Route = createFileRoute("/_app/reports")({
  head: () => ({ meta: [{ title: "Reports" }] }),
  component: ReportsPage,
});
