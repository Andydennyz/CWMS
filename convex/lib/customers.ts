import { v, type Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import {
  contactChannel,
  customerCategory,
  customerStatus,
} from "../schema/customers";
import { EMAIL_PATTERN } from "../shared/customers";
import { isValidPhone, normalizePhone } from "../shared/phone";
import { branchScope, type Staff } from "./access";
import { logAudit } from "./audit";
import { countCustomer, nextNumber } from "./counters";
import { fail, optionalText, requireText } from "./errors";

export const customerFields = v.object({
  fullName: v.string(),
  phone: v.string(),
  altPhone: v.optional(v.string()),
  email: v.optional(v.string()),
  address: v.optional(v.string()),
  latitude: v.optional(v.number()),
  longitude: v.optional(v.number()),
  category: customerCategory,
  preferredChannel: contactChannel,
  messageConsent: v.optional(v.boolean()),
  status: customerStatus,
  notes: v.optional(v.string()),
  branchId: v.id("branches"),
});

function cleanPhone(value: string, label: string) {
  const phone = requireText(value, label, 30);
  if (!isValidPhone(phone))
    fail("BAD_REQUEST", `${label} is not a valid phone number`);
  return { display: phone, normalized: normalizePhone(phone) };
}

function cleanCoordinate(value: number | undefined, limit: number) {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || Math.abs(value) > limit) {
    fail("BAD_REQUEST", "GPS location is out of range");
  }
  return value;
}

export function cleanCustomer(input: Infer<typeof customerFields>) {
  const fullName = requireText(input.fullName, "Full name", 100);
  const phone = cleanPhone(input.phone, "Phone number");
  const alt = input.altPhone?.trim()
    ? cleanPhone(input.altPhone, "Alternative phone number")
    : undefined;
  if (alt?.normalized === phone.normalized) {
    fail(
      "BAD_REQUEST",
      "The alternative number must differ from the main number",
    );
  }
  const email = optionalText(input.email, "Email")?.toLowerCase();
  if (email && !EMAIL_PATTERN.test(email))
    fail("BAD_REQUEST", "Enter a valid email address");
  if (input.preferredChannel === "email" && !email) {
    fail("BAD_REQUEST", "Add an email address or pick another channel");
  }
  if (
    input.messageConsent &&
    input.preferredChannel !== "sms" &&
    input.preferredChannel !== "whatsapp" &&
    input.preferredChannel !== "email"
  ) {
    fail(
      "BAD_REQUEST",
      "Choose SMS, WhatsApp or email before recording messaging consent",
    );
  }
  if ((input.latitude === undefined) !== (input.longitude === undefined)) {
    fail("BAD_REQUEST", "Provide both latitude and longitude");
  }
  return {
    fullName,
    sortName: fullName.toLowerCase(),
    phone: phone.display,
    phoneNormalized: phone.normalized,
    altPhone: alt?.display,
    altPhoneNormalized: alt?.normalized,
    email,
    address: optionalText(input.address, "Address", 300),
    latitude: cleanCoordinate(input.latitude, 90),
    longitude: cleanCoordinate(input.longitude, 180),
    category: input.category,
    preferredChannel: input.preferredChannel,
    status: input.status,
    notes: optionalText(input.notes, "Notes", 2000),
    branchId: input.branchId,
  };
}

/** One phone number identifies one customer, whichever field it was saved in. */
export async function assertPhonesFree(
  ctx: MutationCtx,
  phones: Array<string | undefined>,
  workspaceId?: Id<"workspaces">,
  excludeId?: Id<"customers">,
) {
  for (const phone of phones) {
    if (!phone) continue;
    const primary = workspaceId
      ? await ctx.db
          .query("customers")
          .withIndex("by_workspaceId_and_phoneNormalized", (q) =>
            q.eq("workspaceId", workspaceId).eq("phoneNormalized", phone),
          )
          .take(2)
      : await ctx.db
          .query("customers")
          .withIndex("by_phoneNormalized", (q) =>
            q.eq("phoneNormalized", phone),
          )
          .take(2);
    const alternative = workspaceId
      ? await ctx.db
          .query("customers")
          .withIndex("by_workspaceId_and_altPhoneNormalized", (q) =>
            q.eq("workspaceId", workspaceId).eq("altPhoneNormalized", phone),
          )
          .take(2)
      : await ctx.db
          .query("customers")
          .withIndex("by_altPhoneNormalized", (q) =>
            q.eq("altPhoneNormalized", phone),
          )
          .take(2);
    const owner = [...primary, ...alternative].find((c) => c._id !== excludeId);
    if (owner) {
      fail(
        "CONFLICT",
        `This number belongs to ${owner.fullName} (${owner.number})`,
      );
    }
  }
}

export async function assertBranch(
  ctx: MutationCtx,
  staff: Staff,
  branchId: Id<"branches">,
) {
  branchScope(staff, branchId);
  const branch = await ctx.db.get("branches", branchId);
  if (!branch?.active) fail("BAD_REQUEST", "Choose an active branch");
}

export async function registerCustomer(
  ctx: MutationCtx,
  staff: Staff,
  input: Infer<typeof customerFields>,
): Promise<Id<"customers">> {
  const fields = cleanCustomer(input);
  await assertBranch(ctx, staff, fields.branchId);
  await assertPhonesFree(ctx, [
    fields.phoneNormalized,
    fields.altPhoneNormalized,
  ], staff.employee.workspaceId);

  const number = await nextNumber(ctx, "CUS", staff.employee.workspaceId);
  const consentAt =
    input.messageConsent === true ? new Date().toISOString() : undefined;
  const consentChannel =
    consentAt && fields.preferredChannel !== "phone"
      ? fields.preferredChannel
      : undefined;
  const record = {
    ...fields,
    workspaceId: staff.employee.workspaceId,
    number,
    registeredAt: new Date().toISOString(),
    messageConsentChannel: consentChannel,
    messageConsentAt: consentChannel ? consentAt : undefined,
    messageConsentByUserId: consentChannel ? staff.user._id : undefined,
  };
  const customerId = await ctx.db.insert("customers", record);
  await countCustomer(ctx, record, 1);
  await logAudit(ctx, staff, {
    action: "customer.created",
    entityType: "customer",
    entityId: customerId,
    summary: `Registered ${fields.fullName} (${number})`,
    branchId: fields.branchId,
  });
  return customerId;
}
