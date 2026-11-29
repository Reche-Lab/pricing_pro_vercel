import { describe, expect, it, vi } from "vitest";
import { artworkFramePlacement, artworkFrameExtent, fitArtworkViewport, framedArtworkSize, uncroppedRetouchSize } from "@/domain/artwork/framing";
import { drawArtworkFrame } from "@/components/quotes/artwork-frame-canvas";

describe("shared crop and retouch framing", () => {
  it("preserves scale, both offsets and rotation in the same cut coordinate system", () => {
    expect(artworkFramePlacement(1000, 500, { scale: 0.8, offsetX: 0.4, offsetY: -0.2, rotationDegrees: 30 }))
      .toEqual({ x: 300, y: 0, width: 800, height: 400, rotationDegrees: 30 });
  });
  it("uses cover rather than contain for landscape and portrait uploads", () => {
    for (const [sourceWidth, sourceHeight, expected] of [[1200, 800, [-250, 0, 1500, 1000]], [800, 1200, [0, -250, 1000, 1500]]] as const) {
      const context = Object.fromEntries(["save", "restore", "translate", "rotate", "beginPath", "rect", "clip", "drawImage"].map(key => [key, vi.fn()])) as unknown as CanvasRenderingContext2D;
      const image = {} as CanvasImageSource;
      drawArtworkFrame(context, image, sourceWidth, sourceHeight, 1000, 1000, { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 });
      expect(context.drawImage).toHaveBeenCalledWith(image, ...expected);
      expect(context.clip).not.toHaveBeenCalled();
    }
  });
  it("rotates the entire source around the cut center without an intermediate clip", () => {
    const context = Object.fromEntries(["save", "restore", "translate", "rotate", "beginPath", "rect", "clip", "drawImage"].map(key => [key, vi.fn()])) as unknown as CanvasRenderingContext2D;
    drawArtworkFrame(context, {} as CanvasImageSource, 800, 800, 1000, 500, { scale: 0.8, offsetX: 0.4, offsetY: -0.2, rotationDegrees: 30 });
    expect(context.translate).toHaveBeenNthCalledWith(1, 500, 250);
    expect(context.rotate).toHaveBeenCalledWith(Math.PI / 6);
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 300, -200, 800, 800);
    expect(context.clip).not.toHaveBeenCalled();
  });
  it.each([[1200, 800, 1200, 800], [800, 1200, 800, 1200]])("keeps the entire %i × %i source around the product guides", (width, height, expectedWidth, expectedHeight) => {
    const size = uncroppedRetouchSize(width, height, 1, { scale: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 });
    expect(size).toEqual({ width: expectedWidth, height: expectedHeight, frameWidth: 800, frameHeight: 800 });
  });
  it("contains rotated and displaced corners without shifting the cut center", () => {
    const frame = { scale: 1.5, offsetX: .6, offsetY: -.5, rotationDegrees: 35 };
    const size = uncroppedRetouchSize(1200, 800, 1, frame);
    const extent = artworkFrameExtent(1200, 800, 800, 800, frame);
    expect((size.width - 800) / 2 + extent.x).toBeGreaterThanOrEqual(0);
    expect((size.height - 800) / 2 + extent.y).toBeGreaterThanOrEqual(0);
    expect((size.width - 800) / 2 + extent.x + extent.width).toBeLessThanOrEqual(size.width);
    expect((size.height - 800) / 2 + extent.y + extent.height).toBeLessThanOrEqual(size.height);
    const bounded = uncroppedRetouchSize(10000, 1000, 1, frame);
    expect(bounded.width * bounded.height).toBeLessThan(30_020_000);
    expect(Math.max(bounded.width, bounded.height)).toBeLessThanOrEqual(20000);
  });
  it("bounds the framed canvas without adding transparent margins or upscaling uploads", () => {
    expect(framedArtworkSize(1200, 800, 1)).toEqual({ width: 800, height: 800 });
    expect(framedArtworkSize(800, 1200, 2)).toEqual({ width: 800, height: 400 });
    const large = framedArtworkSize(12000, 8000, 1);
    expect(large.width * large.height).toBeLessThanOrEqual(30_010_000);
  });
  it.each([[1600, 900], [900, 1600], [1000, 1000]])("fits the entire %i × %i canvas by both dimensions", (width, height) => {
    const fitted = fitArtworkViewport(width, height, 320, 180);
    expect(fitted.width).toBeLessThanOrEqual(320);
    expect(fitted.height).toBeLessThanOrEqual(180);
    expect(fitted.width / fitted.height).toBeCloseTo(width / height);
  });
});
