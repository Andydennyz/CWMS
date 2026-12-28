import { describe, expect, it } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { convexTest } from "convex-test";

describe("platform administrator access", () => {
  it("allows only verified identities matching the administrator allowlist", async () => {
    const t = convexTest(schema, modules);

    const firstAdmin = t.withIdentity({
      tokenIdentifier: "test|admin",
      subject: "admin",
      email: "ANDYWESONGA@GMAIL.COM",
      emailVerified: true,
    });
    await expect(firstAdmin.query(api.platformAdmin.getSession, {})).resolves.toEqual({
      email: "andywesonga@gmail.com",
    });

    const secondAdmin = t.withIdentity({
      tokenIdentifier: "test|second-admin",
      subject: "second-admin",
      email: "andywesonga43@gmail.com",
      emailVerified: true,
    });
    await expect(secondAdmin.query(api.platformAdmin.getSession, {})).resolves.toEqual({
      email: "andywesonga43@gmail.com",
    });
  });

  it("rejects unverified and non-allowlisted identities", async () => {
    const t = convexTest(schema, modules);
    const unverified = t.withIdentity({
      tokenIdentifier: "test|unverified",
      subject: "unverified",
      email: "andywesonga@gmail.com",
      emailVerified: false,
    });
    const otherUser = t.withIdentity({
      tokenIdentifier: "test|other",
      subject: "other",
      email: "other@example.com",
      emailVerified: true,
    });

    await expect(unverified.query(api.platformAdmin.getSession, {})).rejects.toThrow(
      "not a platform administrator",
    );
    await expect(otherUser.query(api.platformAdmin.getSession, {})).rejects.toThrow(
      "not a platform administrator",
    );
    await expect(t.query(api.platformAdmin.getSession, {})).rejects.toThrow(
      "Please sign in",
    );
  });
});
