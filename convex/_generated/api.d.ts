/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin_audit from "../admin/audit.js";
import type * as admin_branches from "../admin/branches.js";
import type * as admin_settings from "../admin/settings.js";
import type * as billing from "../billing.js";
import type * as carpet_delivery from "../carpet/delivery.js";
import type * as carpet_deliveryPhotos from "../carpet/deliveryPhotos.js";
import type * as carpet_fleet from "../carpet/fleet.js";
import type * as carpet_orders from "../carpet/orders.js";
import type * as carpet_photos from "../carpet/photos.js";
import type * as carpet_queries from "../carpet/queries.js";
import type * as carpet_quotes from "../carpet/quotes.js";
import type * as carpet_setup from "../carpet/setup.js";
import type * as carpet_workflow from "../carpet/workflow.js";
import type * as customers_mutations from "../customers/mutations.js";
import type * as customers_queries from "../customers/queries.js";
import type * as dashboard from "../dashboard.js";
import type * as finance from "../finance.js";
import type * as http from "../http.js";
import type * as inventory from "../inventory.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_carWash from "../lib/carWash.js";
import type * as lib_counters from "../lib/counters.js";
import type * as lib_customers from "../lib/customers.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_inventory from "../lib/inventory.js";
import type * as lib_notifications from "../lib/notifications.js";
import type * as lib_workspaces from "../lib/workspaces.js";
import type * as migrations from "../migrations.js";
import type * as mpesa from "../mpesa.js";
import type * as notifications from "../notifications.js";
import type * as payments from "../payments.js";
import type * as paystack from "../paystack.js";
import type * as platformAdmin from "../platformAdmin.js";
import type * as reports from "../reports.js";
import type * as schema_audit from "../schema/audit.js";
import type * as schema_billing from "../schema/billing.js";
import type * as schema_carWash from "../schema/carWash.js";
import type * as schema_carpet from "../schema/carpet.js";
import type * as schema_carpetDelivery from "../schema/carpetDelivery.js";
import type * as schema_carpetWorkflow from "../schema/carpetWorkflow.js";
import type * as schema_core from "../schema/core.js";
import type * as schema_customers from "../schema/customers.js";
import type * as schema_finance from "../schema/finance.js";
import type * as schema_inventory from "../schema/inventory.js";
import type * as schema_notifications from "../schema/notifications.js";
import type * as schema_payments from "../schema/payments.js";
import type * as schema_staff from "../schema/staff.js";
import type * as session from "../session.js";
import type * as shared_billing from "../shared/billing.js";
import type * as shared_carWash from "../shared/carWash.js";
import type * as shared_carpet from "../shared/carpet.js";
import type * as shared_carpetQuote from "../shared/carpetQuote.js";
import type * as shared_carpetWorkflow from "../shared/carpetWorkflow.js";
import type * as shared_customers from "../shared/customers.js";
import type * as shared_money from "../shared/money.js";
import type * as shared_notifications from "../shared/notifications.js";
import type * as shared_permissions from "../shared/permissions.js";
import type * as shared_phone from "../shared/phone.js";
import type * as shared_time from "../shared/time.js";
import type * as staff_employees from "../staff/employees.js";
import type * as staff_roles from "../staff/roles.js";
import type * as subscriptions from "../subscriptions.js";
import type * as users from "../users.js";
import type * as washes_jobs from "../washes/jobs.js";
import type * as washes_queries from "../washes/queries.js";
import type * as washes_setup from "../washes/setup.js";
import type * as washes_vehicles from "../washes/vehicles.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "admin/audit": typeof admin_audit;
  "admin/branches": typeof admin_branches;
  "admin/settings": typeof admin_settings;
  billing: typeof billing;
  "carpet/delivery": typeof carpet_delivery;
  "carpet/deliveryPhotos": typeof carpet_deliveryPhotos;
  "carpet/fleet": typeof carpet_fleet;
  "carpet/orders": typeof carpet_orders;
  "carpet/photos": typeof carpet_photos;
  "carpet/queries": typeof carpet_queries;
  "carpet/quotes": typeof carpet_quotes;
  "carpet/setup": typeof carpet_setup;
  "carpet/workflow": typeof carpet_workflow;
  "customers/mutations": typeof customers_mutations;
  "customers/queries": typeof customers_queries;
  dashboard: typeof dashboard;
  finance: typeof finance;
  http: typeof http;
  inventory: typeof inventory;
  "lib/access": typeof lib_access;
  "lib/audit": typeof lib_audit;
  "lib/carWash": typeof lib_carWash;
  "lib/counters": typeof lib_counters;
  "lib/customers": typeof lib_customers;
  "lib/errors": typeof lib_errors;
  "lib/inventory": typeof lib_inventory;
  "lib/notifications": typeof lib_notifications;
  "lib/workspaces": typeof lib_workspaces;
  migrations: typeof migrations;
  mpesa: typeof mpesa;
  notifications: typeof notifications;
  payments: typeof payments;
  paystack: typeof paystack;
  platformAdmin: typeof platformAdmin;
  reports: typeof reports;
  "schema/audit": typeof schema_audit;
  "schema/billing": typeof schema_billing;
  "schema/carWash": typeof schema_carWash;
  "schema/carpet": typeof schema_carpet;
  "schema/carpetDelivery": typeof schema_carpetDelivery;
  "schema/carpetWorkflow": typeof schema_carpetWorkflow;
  "schema/core": typeof schema_core;
  "schema/customers": typeof schema_customers;
  "schema/finance": typeof schema_finance;
  "schema/inventory": typeof schema_inventory;
  "schema/notifications": typeof schema_notifications;
  "schema/payments": typeof schema_payments;
  "schema/staff": typeof schema_staff;
  session: typeof session;
  "shared/billing": typeof shared_billing;
  "shared/carWash": typeof shared_carWash;
  "shared/carpet": typeof shared_carpet;
  "shared/carpetQuote": typeof shared_carpetQuote;
  "shared/carpetWorkflow": typeof shared_carpetWorkflow;
  "shared/customers": typeof shared_customers;
  "shared/money": typeof shared_money;
  "shared/notifications": typeof shared_notifications;
  "shared/permissions": typeof shared_permissions;
  "shared/phone": typeof shared_phone;
  "shared/time": typeof shared_time;
  "staff/employees": typeof staff_employees;
  "staff/roles": typeof staff_roles;
  subscriptions: typeof subscriptions;
  users: typeof users;
  "washes/jobs": typeof washes_jobs;
  "washes/queries": typeof washes_queries;
  "washes/setup": typeof washes_setup;
  "washes/vehicles": typeof washes_vehicles;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
