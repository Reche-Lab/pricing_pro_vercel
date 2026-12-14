// @vitest-environment node
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const css = postcss.parse(
  readFileSync(
    new URL("../../components/studio/studio.module.css", import.meta.url),
    "utf8",
  ),
);
function palette(dark: boolean) {
  const values: Record<string, string> = {};
  css.walkRules((rule) => {
    if (
      !rule.selectors.includes(".studio") &&
      !(dark && rule.selectors.includes('.studio[data-theme="dark"]'))
    )
      return;
    rule.walkDecls((declaration) => {
      if (declaration.prop.startsWith("--"))
        values[declaration.prop] = declaration.value;
    });
  });
  return values;
}
function contrast(first: string, second: string) {
  const luminance = (hex: string) => {
    let raw = hex.replace("#", "");
    if (raw.length === 3) raw = [...raw].map((char) => char + char).join("");
    const rgb = raw.match(/.{2}/g)!.map((part) => {
      const n = parseInt(part, 16) / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const a = luminance(first),
    b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
describe("studio theme palettes", () => {
  it.each([false, true])(
    "keeps labels, secondary text, primary commands and warnings readable (dark=%s)",
    (dark) => {
      const colors = palette(dark);
      for (const background of [
        "--surface",
        "--soft",
        "--studio-control",
        "--studio-preview",
      ])
        for (const text of ["--ink", "--muted"])
          expect(
            contrast(colors[text], colors[background]),
          ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(colors["--accent"], colors["--accent-ink"]),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(colors["--studio-warning"], colors["--studio-warning-ink"]),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(colors["--studio-selected"], colors["--studio-selected-ink"]),
      ).toBeGreaterThanOrEqual(4.5);
      if (dark)
        expect(
          contrast(
            colors["--studio-control-border"],
            colors["--studio-control"],
          ),
        ).toBeGreaterThanOrEqual(3);
    },
  );
  it("leaves the artwork paper and resize handle independent from the UI palette", () => {
    for (const selector of [".artSurface", ".resizeHandle"]) {
      let background = "";
      css.walkRules(selector, (rule) =>
        rule.walkDecls("background", (declaration) => {
          background = declaration.value;
        }),
      );
      expect(background).toBe("#fff");
    }
  });
});
