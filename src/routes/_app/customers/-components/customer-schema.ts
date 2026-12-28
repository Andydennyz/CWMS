import { z } from "zod";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  CONTACT_CHANNELS,
  CUSTOMER_CATEGORIES,
  CUSTOMER_STATUSES,
  type ContactChannel,
  type CustomerCategory,
  type CustomerStatus,
} from "@/convex/shared/customers.ts";
import { isValidPhone } from "@/convex/shared/phone.ts";

const keysOf = <T extends string>(record: Record<T, string>) =>
  Object.keys(record) as T[];

const coordinate = (limit: number) =>
  z
    .string()
    .trim()
    .refine(
      (v) => v === "" || Math.abs(Number(v)) <= limit,
      "Not a valid coordinate",
    );

export const customerSchema = z
  .object({
    fullName: z.string().trim().min(1, "Enter the customer's name"),
    phone: z.string().refine(isValidPhone, "Enter a valid phone number"),
    altPhone: z
      .string()
      .refine(
        (v) => v.trim() === "" || isValidPhone(v),
        "Enter a valid phone number",
      ),
    email: z.union([z.literal(""), z.email("Enter a valid email")]),
    address: z.string(),
    latitude: coordinate(90),
    longitude: coordinate(180),
    category: z.enum(keysOf<CustomerCategory>(CUSTOMER_CATEGORIES)),
    preferredChannel: z.enum(keysOf<ContactChannel>(CONTACT_CHANNELS)),
    messageConsent: z.boolean(),
    status: z.enum(keysOf<CustomerStatus>(CUSTOMER_STATUSES)),
    notes: z.string().max(2000, "Keep notes under 2000 characters"),
    branchId: z.string().min(1, "Choose a branch"),
  })
  .refine((v) => v.preferredChannel !== "email" || v.email !== "", {
    path: ["email"],
    message: "Needed when email is the preferred channel",
  })
  .refine((v) => (v.latitude === "") === (v.longitude === ""), {
    path: ["longitude"],
    message: "Provide both latitude and longitude",
  });

export type CustomerFormValues = z.infer<typeof customerSchema>;

export function toFormValues(
  customer: Doc<"customers"> | undefined,
  defaultBranchId: string,
): CustomerFormValues {
  return {
    fullName: customer?.fullName ?? "",
    phone: customer?.phone ?? "",
    altPhone: customer?.altPhone ?? "",
    email: customer?.email ?? "",
    address: customer?.address ?? "",
    latitude: customer?.latitude?.toString() ?? "",
    longitude: customer?.longitude?.toString() ?? "",
    category: customer?.category ?? "individual",
    preferredChannel: customer?.preferredChannel ?? "sms",
    messageConsent:
      customer?.messageConsentChannel === customer?.preferredChannel,
    status: customer?.status ?? "active",
    notes: customer?.notes ?? "",
    branchId: customer?.branchId ?? defaultBranchId,
  };
}

export function toPayload(values: CustomerFormValues) {
  const { latitude, longitude, branchId, ...rest } = values;
  return {
    ...rest,
    latitude: latitude === "" ? undefined : Number(latitude),
    longitude: longitude === "" ? undefined : Number(longitude),
    branchId: branchId as Id<"branches">,
  };
}
