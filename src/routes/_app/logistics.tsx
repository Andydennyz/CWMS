import { createFileRoute } from "@tanstack/react-router";
import LogisticsPage from "./logistics/-components/logistics-page.tsx";

export const Route = createFileRoute("/_app/logistics")({
  head: () => ({ meta: [{ title: "Logistics" }] }),
  component: LogisticsPage,
});
