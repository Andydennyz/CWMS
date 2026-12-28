import { describe, expect, it } from "vitest";
import { verifyPaystackWebhookSignature } from "./paystack";

async function signature(secret: string, message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const result = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return Array.from(new Uint8Array(result), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

describe("Paystack webhook signature verification", () => {
  it("verifies the timestamped signing-secret format and rejects altered or stale events", async () => {
    const now = 1_800_000_000;
    const body = new TextEncoder().encode('{"event":"charge.success"}');
    const digest = await signature(
      "whsec_example",
      `${now}.${new TextDecoder().decode(body)}`,
    );
    const input = {
      rawBody: body,
      paystackSignature: `t=${now},v1=whk_test:${digest}`,
      legacySignature: null,
      webhookSecret: "whsec_example",
      now,
    };

    await expect(verifyPaystackWebhookSignature(input)).resolves.toBe(true);
    await expect(
      verifyPaystackWebhookSignature({
        ...input,
        rawBody: new TextEncoder().encode('{"event":"charge.failed"}'),
      }),
    ).resolves.toBe(false);
    await expect(
      verifyPaystackWebhookSignature({ ...input, now: now + 301 }),
    ).resolves.toBe(false);
  });

  it("supports Paystack's legacy secret-key signature while it is active", async () => {
    const body = new TextEncoder().encode('{"event":"charge.success"}');
    const digest = await signature(
      "sk_test_example",
      new TextDecoder().decode(body),
    );

    await expect(
      verifyPaystackWebhookSignature({
        rawBody: body,
        paystackSignature: null,
        legacySignature: digest,
        secretKey: "sk_test_example",
      }),
    ).resolves.toBe(true);
  });
});
