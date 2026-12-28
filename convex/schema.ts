import { defineSchema } from "convex/server";
import { auditTables } from "./schema/audit";
import { billingTables } from "./schema/billing";
import { carWashTables } from "./schema/carWash";
import { carpetTables } from "./schema/carpet";
import { carpetDeliveryTables } from "./schema/carpetDelivery";
import { coreTables } from "./schema/core";
import { customerTables } from "./schema/customers";
import { financeTables } from "./schema/finance";
import { inventoryTables } from "./schema/inventory";
import { notificationTables } from "./schema/notifications";
import { paymentTables } from "./schema/payments";
import { staffTables } from "./schema/staff";

export default defineSchema({
  ...coreTables,
  ...staffTables,
  ...customerTables,
  ...carWashTables,
  ...carpetTables,
  ...carpetDeliveryTables,
  ...paymentTables,
  ...billingTables,
  ...inventoryTables,
  ...notificationTables,
  ...financeTables,
  ...auditTables,
});
