import { defineSchema } from "convex/server";
import { auditTables } from "./schema/audit";
import { carWashTables } from "./schema/carWash";
import { carpetTables } from "./schema/carpet";
import { carpetDeliveryTables } from "./schema/carpetDelivery";
import { coreTables } from "./schema/core";
import { customerTables } from "./schema/customers";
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
  ...auditTables,
});
