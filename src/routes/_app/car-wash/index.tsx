import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { z } from "zod";
import BaysPanel from "./-components/bays-panel.tsx";
import HistoryPanel from "./-components/history-panel.tsx";
import PerformancePanel from "./-components/performance-panel.tsx";
import QueueBoard from "./-components/queue-board.tsx";
import RulesPanel from "./-components/rules-panel.tsx";
import ServicesPanel from "./-components/services-panel.tsx";
import RequirePermission from "@/components/app/require-permission.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";

export const Route = createFileRoute("/_app/car-wash/")({
  validateSearch: z.object({
    tab: z
      .enum(["queue", "history", "performance", "services", "bays", "rules"])
      .optional()
      .catch(undefined),
  }),
  head: () => ({ meta: [{ title: "Car Wash" }] }),
  component: () => (
    <RequirePermission anyOf={["washes.view"]}>
      <CarWashPage />
    </RequirePermission>
  ),
});

const TABS = [
  { value: "queue", label: "Live queue", Panel: QueueBoard },
  { value: "history", label: "Jobs", Panel: HistoryPanel },
  { value: "performance", label: "Performance", Panel: PerformancePanel },
  { value: "services", label: "Services", Panel: ServicesPanel },
  { value: "bays", label: "Bays", Panel: BaysPanel },
  { value: "rules", label: "Rules", Panel: RulesPanel },
] as const;

function CarWashPage() {
  const { can } = useWorkspace();
  const { tab = "queue" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const allowed = TABS.filter((t) => t.value !== "rules" || can("washes.configure"));
  const current = allowed.find((t) => t.value === tab) ?? allowed[0];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operations"
        title="Car Wash"
        description="From check-in to collection, updating as your team works."
        actions={
          can("washes.operate") ? (
            <Button nativeButton={false} render={<Link to="/car-wash/check-in" />}>
              <Plus />
              Check in vehicle
            </Button>
          ) : null
        }
      />
      <Tabs
        value={current.value}
        onValueChange={(value) =>
          void navigate({ search: { tab: allowed.find((t) => t.value === value)?.value } })
        }
      >
        <div className="overflow-x-auto overflow-y-hidden pb-1">
          <TabsList>
            {allowed.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {allowed.map(({ value, Panel }) => (
          <TabsContent key={value} value={value} className="pt-3">
            <Panel />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
