export const CUSTOMER_CATEGORIES = {
  individual: "Individual",
  corporate: "Corporate",
  fleet: "Fleet",
  residential: "Residential",
  commercial: "Commercial",
  vip: "VIP",
  walk_in: "Walk-in",
} as const;

export type CustomerCategory = keyof typeof CUSTOMER_CATEGORIES;

export const CUSTOMER_STATUSES = {
  active: "Active",
  inactive: "Inactive",
  blocked: "Blocked",
} as const;

export type CustomerStatus = keyof typeof CUSTOMER_STATUSES;

export const CONTACT_CHANNELS = {
  phone: "Phone call",
  sms: "SMS",
  whatsapp: "WhatsApp",
  email: "Email",
} as const;

export type ContactChannel = keyof typeof CONTACT_CHANNELS;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const CURRENCIES = ["KES", "USD", "EUR", "GBP", "UGX", "TZS", "RWF"] as const;
