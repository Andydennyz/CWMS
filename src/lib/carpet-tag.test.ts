import { describe, expect, it } from "vitest";
import { carpetTagUrl } from "./carpet-tag.ts";

describe("carpetTagUrl", () => {
  it("links a carpet tag to its authenticated carpet order lookup", () => {
    const url = new URL(carpetTagUrl("https://washworks.example", "CAR-00012"));

    expect(url.origin).toBe("https://washworks.example");
    expect(url.pathname).toBe("/carpet-cleaning");
    expect(url.searchParams.get("tag")).toBe("CAR-00012");
  });
});
