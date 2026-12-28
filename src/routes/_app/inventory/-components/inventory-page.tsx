import { createElement, useState } from "react";
import {
  AlertTriangle,
  ClipboardList,
  Package,
  Settings2,
  Truck,
} from "lucide-react";
import PageHeader from "@/components/page-header.tsx";
import { useWorkspace } from "@/components/app/workspace-context.ts";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs.tsx";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel";
import { useAuthedQuery } from "@/hooks/use-authed-query.ts";
import {
  LowStockPanel,
  MovementPanel,
  ProductPanel,
  PurchaseOrdersPanel,
  RulesPanel,
  SuppliersPanel,
} from "./inventory-panels.tsx";

const TABS = [
  { value: "products", label: "Products & barcodes", icon: Package },
  { value: "movements", label: "Stock movements", icon: ClipboardList },
  { value: "rules", label: "Consumption rules", icon: Settings2 },
  { value: "low_stock", label: "Low stock", icon: AlertTriangle },
  { value: "suppliers", label: "Suppliers", icon: Truck },
  { value: "orders", label: "Purchase orders", icon: ClipboardList },
] as const;

export default function InventoryPage() {
  const { can, branchId, branches, employee } = useWorkspace();
  const activeBranchId: Id<"branches"> | undefined =
    branchId ??
    employee.branchId ??
    branches.find((branch) => branch.active)?._id;
  const [tab, setTab] = useState("products");
  const workspace = useAuthedQuery(
    api.inventory.workspace,
    activeBranchId && can("inventory.view")
      ? { branchId: activeBranchId }
      : "skip",
  );

  if (!can("inventory.view")) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Stock control" title="Inventory" />
        <p className="text-sm text-muted-foreground">
          Your role does not have access to inventory.
        </p>
      </div>
    );
  }
  if (!activeBranchId) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Stock control" title="Inventory" />
        <p className="text-sm text-muted-foreground">
          Add or select an active branch to continue.
        </p>
      </div>
    );
  }
  if (!workspace) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Stock control" title="Inventory" />
        <div className="rounded-xl border p-6 text-sm text-muted-foreground">
          Loading inventory workspace…
        </div>
      </div>
    );
  }

  const tabs = TABS.filter((item) => {
    if (item.value === "rules" || item.value === "suppliers") {
      return can("inventory.manage");
    }
    if (item.value === "orders") {
      return can("inventory.manage") || can("inventory.receive");
    }
    return true;
  });
  const currentTab = tabs.some((item) => item.value === tab)
    ? tab
    : (tabs[0]?.value ?? "products");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={workspace.branch.name}
        title="Inventory"
        description="Track supplies and retail products, receive purchase orders, and keep an auditable stock ledger."
      />
      <Tabs value={currentTab} onValueChange={setTab}>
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
        <TabsContent value="products" className="pt-3">
          <ProductPanel
            branchId={activeBranchId}
            workspace={workspace}
            canManage={can("inventory.manage")}
            canAdjust={can("inventory.adjust")}
          />
        </TabsContent>
        <TabsContent value="movements" className="pt-3">
          <MovementPanel workspace={workspace} />
        </TabsContent>
        <TabsContent value="rules" className="pt-3">
          <RulesPanel
            branchId={activeBranchId}
            workspace={workspace}
            canManage={can("inventory.manage")}
          />
        </TabsContent>
        <TabsContent value="low_stock" className="pt-3">
          <LowStockPanel
            workspace={workspace}
            canAdjust={can("inventory.adjust")}
          />
        </TabsContent>
        <TabsContent value="suppliers" className="pt-3">
          <SuppliersPanel
            branchId={activeBranchId}
            workspace={workspace}
            canManage={can("inventory.manage")}
          />
        </TabsContent>
        <TabsContent value="orders" className="pt-3">
          <PurchaseOrdersPanel
            branchId={activeBranchId}
            workspace={workspace}
            canManage={can("inventory.manage")}
            canReceive={can("inventory.receive")}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
