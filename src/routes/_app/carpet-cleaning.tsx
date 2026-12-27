import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import RequirePermission from "@/components/app/require-permission.tsx";
import CarpetCleaningPage from "./carpet-cleaning/-components/carpet-cleaning-page.tsx";

export const Route = createFileRoute("/_app/carpet-cleaning")({
  validateSearch: z.object({
    tab: z.enum(["orders", "pricing"]).optional().catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Carpet Cleaning" }] }),
  component: CarpetCleaningRoute,
});

function CarpetCleaningRoute() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <RequirePermission anyOf={["carpets.view"]}>
      <CarpetCleaningPage
        tab={tab ?? "orders"}
        onTabChange={(next) => void navigate({ search: { tab: next } })}
      />
    </RequirePermission>
  );
}
