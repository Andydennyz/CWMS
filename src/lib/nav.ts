import {
  Bell,
  Car,
  ChartColumn,
  IdCard,
  Layers,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/convex/shared/permissions.ts";
import type { RoutePath } from "@/router.tsx";

export type NavItem = {
  label: string;
  to: RoutePath;
  icon: LucideIcon;
  /** Shown when the person holds at least one of these. */
  anyOf?: Permission[];
  /** Not built yet: listed for administrators only. */
  planned?: boolean;
};

export const NAV_ITEMS: NavItem[] = [
  { label: "Overview", to: "/overview", icon: LayoutDashboard },
  {
    label: "Customers",
    to: "/customers",
    icon: Users,
    anyOf: ["customers.view"],
  },
  { label: "Car Wash", to: "/car-wash", icon: Car, anyOf: ["washes.view"] },
  {
    label: "Carpet Cleaning",
    to: "/carpet-cleaning",
    icon: Layers,
    anyOf: ["carpets.view"],
  },
  {
    label: "POS & Billing",
    to: "/pos",
    icon: ReceiptText,
    anyOf: ["pos.view", "pos.checkout"],
  },
  {
    label: "Inventory",
    to: "/inventory",
    icon: Package,
    anyOf: ["inventory.view"],
  },
  {
    label: "Logistics",
    to: "/logistics",
    icon: Truck,
    anyOf: ["carpets.dispatch", "carpets.drive"],
  },
  {
    label: "Employees",
    to: "/employees",
    icon: IdCard,
    anyOf: ["staff.view", "roles.manage"],
  },
  { label: "Finance", to: "/finance", icon: Wallet, anyOf: ["finance.view"] },
  {
    label: "Reports",
    to: "/reports",
    icon: ChartColumn,
    anyOf: ["reports.view"],
  },
  {
    label: "Notifications",
    to: "/notifications",
    icon: Bell,
    anyOf: ["notifications.view"],
  },
  {
    label: "Settings",
    to: "/settings",
    icon: Settings,
    anyOf: ["settings.manage", "branches.manage", "audit.view"],
  },
];

export function visibleNav(permissions: Permission[]): NavItem[] {
  return NAV_ITEMS.filter((item) => {
    if (item.planned) return permissions.includes("settings.manage");
    return !item.anyOf || item.anyOf.some((p) => permissions.includes(p));
  });
}
