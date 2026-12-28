import { createFileRoute } from "@tanstack/react-router";
import RequirePermission from "@/components/app/require-permission.tsx";
import PosPage from "./pos/-components/pos-page.tsx";

export const Route = createFileRoute("/_app/pos")({
  head: () => ({ meta: [{ title: "POS & Billing" }] }),
  component: () => (
    <RequirePermission anyOf={["pos.view", "pos.checkout"]}>
      <PosPage />
    </RequirePermission>
  ),
});
