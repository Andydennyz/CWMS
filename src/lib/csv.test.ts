import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv.ts";

describe("csv export", () => {
  it("neutralises spreadsheet formulas but keeps phone numbers", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("@cmd")).toBe(`"'@cmd"`);
    expect(csvCell("+1+2")).toBe(`"'+1+2"`);
    expect(csvCell("+254 712 345678")).toBe(`"+254 712 345678"`);
  });

  it("escapes quotes and separates rows", () => {
    expect(toCsv(["Name"], [['Jane "JJ", W']])).toBe('"Name"\r\n"Jane ""JJ"", W"');
  });
});
