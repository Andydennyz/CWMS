import { createFileRoute } from "@tanstack/react-router";
import InventoryPage from "./inventory/-components/inventory-page.tsx";

export const Route = createFileRoute("/_app/inventory")({
  head: () => ({ meta: [{ title: "Inventory" }] }),
  component: InventoryPage,
});
