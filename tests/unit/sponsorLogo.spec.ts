import { describe, expect, it } from "vitest";
import { cropDrawRect, wholeImageFitZoom } from "@/utils/imageCrop";
import { normalizeWebsiteInput, reindexPendingAfterRemoval } from "@/utils/sponsorDrafts";

describe("wholeImageFitZoom", () => {
  it("fits a square logo into a 3:1 frame at 1/3 zoom", () => {
    expect(wholeImageFitZoom(1, 3)).toBeCloseTo(1 / 3);
  });
  it("fits a very wide logo (6:1) into 3:1 at 1/2 zoom", () => {
    expect(wholeImageFitZoom(6, 3)).toBeCloseTo(0.5);
  });
  it("never zooms in past 1 and survives bad input", () => {
    expect(wholeImageFitZoom(3, 3)).toBe(1);
    expect(wholeImageFitZoom(0, 3)).toBe(1);
  });
});

describe("cropDrawRect", () => {
  it("adds transparent padding when the crop extends past the image", () => {
    // 100x100 image, crop 300x100 centered (100px of padding each side), output 300x100.
    const r = cropDrawRect(100, 100, { x: -100, y: 0, width: 300, height: 100 }, 300, 100);
    expect(r).toEqual({ sx: 0, sy: 0, sw: 100, sh: 100, dx: 100, dy: 0, dw: 100, dh: 100 });
  });
  it("is a plain copy for an in-bounds crop", () => {
    const r = cropDrawRect(400, 200, { x: 50, y: 20, width: 200, height: 100 }, 100, 50);
    expect(r).toEqual({ sx: 50, sy: 20, sw: 200, sh: 100, dx: 0, dy: 0, dw: 100, dh: 50 });
  });
  it("returns null when the crop misses the image", () => {
    expect(cropDrawRect(100, 100, { x: 200, y: 0, width: 50, height: 50 }, 50, 50)).toBeNull();
  });
});

describe("sponsor row helpers", () => {
  it("adds https:// to bare domains only", () => {
    expect(normalizeWebsiteInput(" kelloggs.com ")).toBe("https://kelloggs.com");
    expect(normalizeWebsiteInput("http://x.mx")).toBe("http://x.mx");
    expect(normalizeWebsiteInput("")).toBe("");
  });
  it("keeps pending logo files attached to the right sponsor after a removal", () => {
    const a = new File(["a"], "a.png");
    const c = new File(["c"], "c.png");
    const pending = new Map<number, File>([
      [0, a],
      [1, new File(["b"], "b.png")],
      [2, c],
    ]);
    const next = reindexPendingAfterRemoval(pending, 1);
    expect([...next.entries()]).toEqual([
      [0, a],
      [1, c],
    ]);
  });
});
