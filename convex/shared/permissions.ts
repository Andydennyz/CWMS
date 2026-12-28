export const PERMISSIONS = [
  { key: "dashboard.view", group: "Overview", label: "View the dashboard" },
  { key: "customers.view", group: "Customers", label: "View customers" },
  {
    key: "customers.manage",
    group: "Customers",
    label: "Add and edit customers",
  },
  {
    key: "customers.export",
    group: "Customers",
    label: "Export the customer list",
  },
  { key: "staff.view", group: "Employees", label: "View employees" },
  {
    key: "staff.manage",
    group: "Employees",
    label: "Invite, edit and suspend employees",
  },
  {
    key: "washes.view",
    group: "Car wash",
    label: "View the car wash queue and history",
  },
  {
    key: "washes.operate",
    group: "Car wash",
    label: "Check in vehicles and manage jobs",
  },
  {
    key: "washes.perform",
    group: "Car wash",
    label: "Be assigned as attendant and update own jobs",
  },
  {
    key: "washes.inspect",
    group: "Car wash",
    label: "Pass or fail quality inspection",
  },
  { key: "washes.bays", group: "Car wash", label: "Manage washing bays" },
  {
    key: "washes.configure",
    group: "Car wash",
    label: "Change services, prices, stages and commission",
  },
  {
    key: "carpets.view",
    group: "Carpet cleaning",
    label: "View carpet orders and pricing",
  },
  {
    key: "carpets.manage",
    group: "Carpet cleaning",
    label: "Register carpet orders",
  },
  {
    key: "carpets.configure",
    group: "Carpet cleaning",
    label: "Change carpet pricing and charges",
  },
  {
    key: "carpets.discount",
    group: "Carpet cleaning",
    label: "Apply discounts to carpet orders",
  },
  {
    key: "carpets.process",
    group: "Carpet cleaning",
    label: "Move carpets through processing stages",
  },
  {
    key: "carpets.inspect",
    group: "Carpet cleaning",
    label: "Upload inspection photos and record quality checks",
  },
  {
    key: "carpets.quotes",
    group: "Carpet cleaning",
    label: "Create customer quote approval links",
  },
  {
    key: "carpets.dispatch",
    group: "Carpet cleaning",
    label: "Manage carpet dispatch, drivers and fleet",
  },
  {
    key: "carpets.drive",
    group: "Carpet cleaning",
    label: "Complete assigned carpet pickup and delivery stops",
  },
  {
    key: "carpets.deliveryOverride",
    group: "Carpet cleaning",
    label: "Override missing customer delivery confirmation",
  },
  {
    key: "commissions.view",
    group: "Car wash",
    label: "View everyone's performance and commission",
  },
  {
    key: "payments.record",
    group: "Payments",
    label: "Take payments and release vehicles",
  },
  {
    key: "payments.credit",
    group: "Payments",
    label: "Give discounts and release on credit",
  },
  {
    key: "payments.reverse",
    group: "Payments",
    label: "Reverse posted payments",
  },
  { key: "pos.view", group: "POS & billing", label: "View POS and invoices" },
  {
    key: "pos.checkout",
    group: "POS & billing",
    label: "Create checkout invoices and take payments",
  },
  {
    key: "billing.catalog",
    group: "POS & billing",
    label: "Manage POS services, packages and products",
  },
  {
    key: "billing.refund",
    group: "POS & billing",
    label: "Refund payments and issue credit notes",
  },
  {
    key: "billing.credit",
    group: "POS & billing",
    label: "Authorise invoice credit",
  },
  {
    key: "billing.discount",
    group: "POS & billing",
    label: "Apply invoice discounts",
  },
  {
    key: "billing.shifts",
    group: "POS & billing",
    label: "Open and reconcile own cashier shifts",
  },
  {
    key: "billing.shifts.approve",
    group: "POS & billing",
    label: "Approve cashier reconciliations",
  },
  {
    key: "billing.configure",
    group: "POS & billing",
    label: "Configure tax, receipts and invoice numbering",
  },
  {
    key: "inventory.view",
    group: "Inventory",
    label: "View inventory and stock movements",
  },
  {
    key: "inventory.manage",
    group: "Inventory",
    label: "Manage products, suppliers and consumption rules",
  },
  {
    key: "inventory.receive",
    group: "Inventory",
    label: "Receive purchase orders into stock",
  },
  {
    key: "inventory.adjust",
    group: "Inventory",
    label: "Make audited stock adjustments",
  },
  {
    key: "finance.view",
    group: "Finance",
    label: "View financial reports, balances and ledger",
  },
  {
    key: "finance.manage",
    group: "Finance",
    label: "Submit expenses and supplier bills",
  },
  {
    key: "finance.approve",
    group: "Finance",
    label: "Approve or reject submitted expenses and bills",
  },
  {
    key: "finance.transact",
    group: "Finance",
    label: "Record bill payments and carpet receipts",
  },
  {
    key: "finance.reconcile",
    group: "Finance",
    label: "Match bank statements and reconcile cashier shifts",
  },
  {
    key: "reports.view",
    group: "Reports",
    label: "View operational, customer, staff and stock reports",
  },
  {
    key: "notifications.view",
    group: "Notifications",
    label: "View message history and delivery status",
  },
  {
    key: "notifications.send",
    group: "Notifications",
    label: "Send messages and retry failed deliveries",
  },
  {
    key: "notifications.manage",
    group: "Notifications",
    label: "Manage message templates",
  },
  { key: "branches.all", group: "Branches", label: "Work across all branches" },
  { key: "branches.manage", group: "Branches", label: "Add and edit branches" },
  {
    key: "settings.manage",
    group: "Administration",
    label: "Change business settings",
  },
  {
    key: "roles.manage",
    group: "Administration",
    label: "Edit roles and permissions",
  },
  { key: "audit.view", group: "Administration", label: "View the audit log" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];

export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);

export function isPermission(value: string): value is Permission {
  return ALL_PERMISSIONS.some((key) => key === value);
}

/** Full-access roles pick up permissions added later without a data migration. */
export function effectivePermissions(role: {
  fullAccess: boolean;
  permissions: string[];
}): Permission[] {
  return role.fullAccess
    ? ALL_PERMISSIONS
    : role.permissions.filter(isPermission);
}

/** Nobody may hand out, or take over, more access than they hold themselves. */
export function canGrant(actor: Permission[], target: Permission[]): boolean {
  return target.every((permission) => actor.includes(permission));
}

type DefaultRole = {
  key: string;
  name: string;
  fullAccess: boolean;
  permissions: Permission[];
};

const CUSTOMER_DESK: Permission[] = ["customers.view", "customers.manage"];

export const DEFAULT_ROLES: DefaultRole[] = [
  {
    key: "super_admin",
    name: "Super Administrator",
    fullAccess: true,
    permissions: [],
  },
  {
    key: "business_owner",
    name: "Business Owner",
    fullAccess: true,
    permissions: [],
  },
  {
    key: "general_manager",
    name: "General Manager",
    fullAccess: false,
    permissions: ALL_PERMISSIONS.filter((p) => p !== "roles.manage"),
  },
  {
    key: "branch_manager",
    name: "Branch Manager",
    fullAccess: false,
    permissions: [
      "dashboard.view",
      ...CUSTOMER_DESK,
      "customers.export",
      "staff.view",
      "staff.manage",
      "audit.view",
      "washes.view",
      "washes.operate",
      "washes.perform",
      "washes.inspect",
      "washes.bays",
      "carpets.view",
      "carpets.manage",
      "carpets.configure",
      "carpets.discount",
      "carpets.process",
      "carpets.inspect",
      "carpets.quotes",
      "carpets.dispatch",
      "carpets.deliveryOverride",
      "commissions.view",
      "payments.record",
      "payments.credit",
      "payments.reverse",
      "pos.view",
      "pos.checkout",
      "billing.catalog",
      "billing.refund",
      "billing.credit",
      "billing.discount",
      "billing.shifts",
      "billing.shifts.approve",
      "billing.configure",
      "inventory.view",
      "inventory.manage",
      "inventory.receive",
      "inventory.adjust",
      "finance.view",
      "finance.manage",
      "finance.approve",
      "finance.transact",
      "finance.reconcile",
      "reports.view",
      "notifications.view",
      "notifications.send",
      "notifications.manage",
    ],
  },
  {
    key: "accountant",
    name: "Accountant",
    fullAccess: false,
    permissions: [
      "dashboard.view",
      "customers.view",
      "customers.export",
      "branches.all",
      "audit.view",
      "washes.view",
      "carpets.view",
      "commissions.view",
      "payments.reverse",
      "pos.view",
      "billing.refund",
      "billing.shifts",
      "billing.shifts.approve",
      "finance.view",
      "finance.manage",
      "finance.approve",
      "finance.transact",
      "finance.reconcile",
      "reports.view",
    ],
  },
  {
    key: "cashier",
    name: "Cashier",
    fullAccess: false,
    permissions: [
      ...CUSTOMER_DESK,
      "washes.view",
      "washes.operate",
      "carpets.view",
      "carpets.manage",
      "carpets.quotes",
      "payments.record",
      "pos.view",
      "pos.checkout",
      "billing.shifts",
    ],
  },
  {
    key: "wash_supervisor",
    name: "Car Wash Supervisor",
    fullAccess: false,
    permissions: [
      ...CUSTOMER_DESK,
      "staff.view",
      "washes.view",
      "washes.operate",
      "washes.perform",
      "washes.inspect",
      "commissions.view",
    ],
  },
  {
    key: "wash_attendant",
    name: "Car Wash Attendant",
    fullAccess: false,
    permissions: ["customers.view", "washes.view", "washes.perform"],
  },
  {
    key: "carpet_supervisor",
    name: "Carpet Cleaning Supervisor",
    fullAccess: false,
    permissions: [
      ...CUSTOMER_DESK,
      "staff.view",
      "carpets.view",
      "carpets.manage",
      "carpets.configure",
      "carpets.discount",
      "carpets.process",
      "carpets.inspect",
      "carpets.quotes",
      "carpets.dispatch",
      "carpets.deliveryOverride",
    ],
  },
  {
    key: "carpet_technician",
    name: "Carpet Cleaning Technician",
    fullAccess: false,
    permissions: [
      "customers.view",
      "carpets.view",
      "carpets.process",
      "carpets.inspect",
    ],
  },
  {
    key: "driver",
    name: "Driver",
    fullAccess: false,
    permissions: ["carpets.drive"],
  },
  {
    key: "finance_manager",
    name: "Finance Manager",
    fullAccess: false,
    permissions: [
      "finance.view",
      "finance.manage",
      "finance.approve",
      "finance.transact",
      "finance.reconcile",
      "billing.shifts.approve",
      "reports.view",
    ],
  },
  {
    key: "inventory_manager",
    name: "Inventory Manager",
    fullAccess: false,
    permissions: [
      "inventory.view",
      "inventory.manage",
      "inventory.receive",
      "inventory.adjust",
    ],
  },
  {
    key: "customer_support",
    name: "Customer Support",
    fullAccess: false,
    permissions: [...CUSTOMER_DESK, "branches.all", "washes.view"],
  },
];
