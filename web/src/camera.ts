/**
 * Rule 34: the camera direction on the compositor side. For a zoom the world is
 * rendered at `k` device pixels per logical pixel (the integer below 1.5 × scale:
 * 3 at scale 2) and cropped, so every pixel stays square; the HUD, the ticker and
 * the cards are drawn by the caller without any transform. Output scale 1 has no
 * room for it and never zooms. DOM-bound, used by main.ts and hall-preview.ts.
 */
import { H, W } from "./layout.ts";
import { CAMERA_ZOOM_MAX } from "./view.ts";
import type { CameraView, Ctx } from "./view.ts";

/** Transform for the text that belongs to the world: device = logical · scale · a + (e, f). */
export interface TextTransform {
  a: number;
  e: number;
  f: number;
}

export interface ZoomRender {
  /**
   * Paints the world for this frame: straight into `plain` (the 640×360 canvas) when there is
   * no camera, else big, cropped, into the zoom canvas. Returns the text transform when zoomed.
   */
  render(cam: CameraView | undefined, paintWorld: (ctx: Ctx) => void): TextTransform | null;
}

function ctx2d(canvas: HTMLCanvasElement): Ctx {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return ctx;
}

export function createZoomRender(plainCanvas: HTMLCanvasElement, plain: Ctx, scale: number): ZoomRender {
  const k = Math.floor(scale * CAMERA_ZOOM_MAX);
  const zmax = k / scale;
  if (zmax <= 1) {
    return {
      render: (_cam, paintWorld) => {
        paintWorld(plain);
        return null;
      },
    };
  }
  const zoomCanvas = document.createElement("canvas");
  zoomCanvas.width = W * scale;
  zoomCanvas.height = H * scale;
  zoomCanvas.style.display = "none";
  zoomCanvas.style.imageRendering = "pixelated";
  plainCanvas.after(zoomCanvas);
  const zoomCtx = ctx2d(zoomCanvas);
  zoomCtx.imageSmoothingEnabled = false;
  const bigCanvas = document.createElement("canvas");
  bigCanvas.width = W * k;
  bigCanvas.height = H * k;
  const big = ctx2d(bigCanvas);

  return {
    render(cam, paintWorld) {
      if (!cam || cam.zoom <= 1.001) {
        zoomCanvas.style.display = "none";
        plainCanvas.style.visibility = "visible";
        paintWorld(plain);
        return null;
      }
      const zoom = 1 + (zmax - 1) * Math.min(1, (cam.zoom - 1) / (CAMERA_ZOOM_MAX - 1));
      const sw = Math.round((W * k) / zoom);
      const sh = Math.round((sw * H) / W);
      const sx = Math.round(Math.min(W * k - sw, Math.max(0, cam.x * k - sw / 2)));
      const sy = Math.round(Math.min(H * k - sh, Math.max(0, cam.y * k - sh / 2)));
      big.setTransform(k, 0, 0, k, 0, 0);
      big.imageSmoothingEnabled = false;
      paintWorld(big);
      zoomCtx.clearRect(0, 0, zoomCanvas.width, zoomCanvas.height);
      zoomCtx.drawImage(bigCanvas, sx, sy, sw, sh, 0, 0, zoomCanvas.width, zoomCanvas.height);
      zoomCanvas.style.display = "block";
      plainCanvas.style.visibility = "hidden";
      const a = (W * k) / sw;
      return { a, e: (-sx / k) * scale * a, f: (-sy / k) * scale * a };
    },
  };
}
