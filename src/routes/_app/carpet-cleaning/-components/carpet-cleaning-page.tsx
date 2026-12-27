import { createElement, useState } from "react";
import { Plus, ReceiptText, Settings2 } from "lucide-react";
import OrderDetailDialog from "./order-detail-dialog.tsx";
import OrderForm from "./order-form.tsx";
import OrdersPanel from "./orders-panel.tsx";
import PricingPanel from "./pricing-panel.tsx";
import ProcessingPanel from "./processing-panel.tsx";
import WorkflowSettingsPanel from "./workflow-settings-panel.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import PageHeader from "@/components/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs.tsx";
import type { Id } from "@/convex/_generated/dataModel";

export default function CarpetCleaningPage({
  tab,
  initialTag,
  onTabChange,
}: {
  tab: "orders" | "processing" | "pricing" | "workflow";
  initialTag?: string;
  onTabChange: (tab: "orders" | "processing" | "pricing" | "workflow") => void;
}) {
  const { branches, branchId, employee, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<Id<"carpetOrders">>();
  const activeBranch = branches.find((branch) => branch.active);
  const orderBranchId = branchId ?? employee.branchId ?? activeBranch?._id;
  const pricingBranchId = branchId ?? employee.branchId ?? activeBranch?._id;
  const canConfigure = can("carpets.configure");
  const tabs = [
    { value: "orders" as const, label: "Orders", icon: ReceiptText },
    ...(can("carpets.process") || can("carpets.inspect")
      ? [{ value: "processing" as const, label: "Processing", icon: Settings2 }]
      : []),
    ...(canConfigure
      ? [{ value: "pricing" as const, label: "Pricing", icon: Settings2 }]
      : []),
    ...(canConfigure
      ? [
          {
            value: "workflow" as const,
            label: "Workflow setup",
            icon: Settings2,
          },
        ]
      : []),
  ];
  const currentTab = tabs.some((item) => item.value === tab) ? tab : "orders";

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Carpet operations"
        title="Carpet Cleaning"
        description="Register each carpet, calculate a transparent quote, and keep its tracking number with the order."
        actions={
          can("carpets.manage") ? (
            <Button onClick={() => setCreating(true)}>
              <Plus />
              New carpet order
            </Button>
          ) : null
        }
      />
      <Tabs
        value={currentTab}
        onValueChange={(value) => {
          const next = tabs.find((item) => item.value === value);
          if (next) onTabChange(next.value);
        }}
      >
        <div className="overflow-x-auto overflow-y-hidden pb-1">
          <TabsList>
            {tabs.map((item) => (
              <TabsTrigger key={item.value} value={item.value}>
                {createElement(item.icon)}
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="orders" className="pt-3">
          <OrdersPanel
            key={initialTag ?? "orders"}
            branchId={branchId}
            initialTag={initialTag}
            selectedOrderId={selectedOrderId}
            onSelectOrder={setSelectedOrderId}
          />
        </TabsContent>
        {can("carpets.process") || can("carpets.inspect") ? (
          <TabsContent value="processing" className="pt-3">
            <ProcessingPanel branchId={orderBranchId} />
          </TabsContent>
        ) : null}
        {canConfigure ? (
          <TabsContent value="pricing" className="pt-3">
            {pricingBranchId ? (
              <PricingPanel key={pricingBranchId} branchId={pricingBranchId} />
            ) : (
              <p className="rounded-xl border p-5 text-sm text-muted-foreground">
                Add an active branch before configuring carpet prices.
              </p>
            )}
          </TabsContent>
        ) : null}
        {canConfigure ? (
          <TabsContent value="workflow" className="pt-3">
            {pricingBranchId ? (
              <WorkflowSettingsPanel
                key={pricingBranchId}
                branchId={pricingBranchId}
              />
            ) : (
              <p className="rounded-xl border p-5 text-sm text-muted-foreground">
                Add an active branch before configuring carpet processing.
              </p>
            )}
          </TabsContent>
        ) : null}
      </Tabs>
      {orderBranchId ? (
        <Dialog
          open={creating}
          onOpenChange={(open) => {
            if (!open) setCreating(false);
          }}
        >
          <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
            <DialogHeader>
              <DialogTitle className="font-heading">
                New carpet order
              </DialogTitle>
            </DialogHeader>
            <OrderForm
              key={orderBranchId}
              initialBranchId={orderBranchId}
              onCreated={(id) => {
                setCreating(false);
                setSelectedOrderId(id);
              }}
              onCancel={() => setCreating(false)}
              onGoPricing={() => onTabChange("pricing")}
            />
          </DialogContent>
        </Dialog>
      ) : null}
      <OrderDetailDialog
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(undefined)}
      />
    </div>
  );
}
