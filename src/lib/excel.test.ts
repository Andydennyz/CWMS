import { describe, expect, it } from "vitest";
import { toExcelXml } from "./excel";

describe("Excel XML export", () => {
  it("writes spreadsheet-safe text cells and numeric cells", () => {
    const xml = toExcelXml([
      ["Customer", "Visits"],
      ['=HYPERLINK("https://example.com")', "A&B <Services>\u0000"],
      ["Repeat customer", 2],
    ]);

    expect(xml).toContain(
      'ss:Type="String">=HYPERLINK(&quot;https://example.com&quot;)',
    );
    expect(xml).toContain('ss:Type="String">A&amp;B &lt;Services&gt;');
    expect(xml).not.toContain("\u0000");
    expect(xml).toContain('ss:Type="Number">2</Data>');
  });
});
