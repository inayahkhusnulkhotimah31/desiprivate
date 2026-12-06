import { Canvas, FabricImage, Rect, Shadow } from "fabric";
import { ASSETS, CANVAS, EXPORT_CONFIG, PHOTO_LIMITS, SAFE_ZONE } from "./config.js";
import { createDynamicTexts, updateDynamicTexts } from "./textRenderer.js";

const WORKSPACE_PAD = 110;
const TOTAL_W = CANVAS.width + WORKSPACE_PAD * 2;
const TOTAL_H = CANVAS.height + WORKSPACE_PAD * 2;

function loadFabricImage(url) {
  return FabricImage.fromURL(url, { crossOrigin: "anonymous" });
}

export class CardEditor {
  constructor(canvasEl, shellEl, initialValues) {
    this.canvasEl = canvasEl;
    this.shellEl = shellEl;
    this.initialValues = initialValues;
    this.canvas = null;
    this.bgImage = null;
    this.fgImage = null;
    this.photoImage = null;
    this.photoCropMeta = null;
    this.textObjects = {};
    this.pinchState = null;
    this.resizeObserver = null;
  }

  async init() {
    this.canvas = new Canvas(this.canvasEl, {
      width: TOTAL_W,
      height: TOTAL_H,
      preserveObjectStacking: true,
      controlsAboveOverlay: true,
      selection: false,
      uniformScaling: true,
      backgroundColor: "transparent"
    });
    this.canvas.setViewportTransform([1, 0, 0, 1, WORKSPACE_PAD, WORKSPACE_PAD]);

    const [bgImage, fgImage] = await Promise.all([
      loadFabricImage(ASSETS.background),
      loadFabricImage(ASSETS.foreground)
    ]);

    this.bgImage = bgImage;
    this.bgImage.set({
      left: 0,
      top: 0,
      originX: "left",
      originY: "top",
      scaleX: CANVAS.width / bgImage.width,
      scaleY: CANVAS.height / bgImage.height,
      shadow: new Shadow({
        color: "rgba(15, 23, 42, 0.16)",
        blur: 36,
        offsetX: 0,
        offsetY: 16
      }),
      selectable: false,
      evented: false
    });

    this.fgImage = fgImage;
    this.fgImage.set({
      left: 0,
      top: 0,
      originX: "left",
      originY: "top",
      scaleX: CANVAS.width / fgImage.width,
      scaleY: CANVAS.height / fgImage.height,
      selectable: false,
      evented: false
    });

    this.canvas.add(this.bgImage);
    this.canvas.add(this.fgImage);
    this.textObjects = createDynamicTexts(this.canvas, this.initialValues);
    this.enforceLayerOrder();

    this.bindCanvasEvents();
    this.bindTouchPinch();
    this.bindResponsiveFit();
    this.canvas.requestRenderAll();
  }

  enforceLayerOrder() {
    if (!this.canvas) return;
    let idx = 0;
    if (this.bgImage) {
      this.canvas.moveObjectTo(this.bgImage, idx);
      idx += 1;
    }
    if (this.photoImage) {
      this.canvas.moveObjectTo(this.photoImage, idx);
      idx += 1;
    }
    if (this.fgImage) {
      this.canvas.moveObjectTo(this.fgImage, idx);
      idx += 1;
    }
    for (const key of ["contestName", "contestSub", "studentName", "studentClass"]) {
      const obj = this.textObjects[key];
      if (obj) {
        this.canvas.moveObjectTo(obj, idx);
        idx += 1;
      }
    }
  }

  getDefaultScale(img) {
    const rawH = img.height || 1;
    const rawW = img.width || 1;
    const byH = (SAFE_ZONE.height * PHOTO_LIMITS.defaultHeightRatio) / rawH;
    const byW = SAFE_ZONE.width / rawW;
    return Math.min(byH, byW);
  }

  normalizePhotoScale(img) {
    if (!img) return;
    const minScale = 60 / Math.max(img.width || 1, img.height || 1);
    const maxScale = (CANVAS.height * 2.5) / Math.max(img.height || 1, 1);
    const s = Math.max(minScale, Math.min(maxScale, img.scaleY || img.scaleX || minScale));
    if (img.scaleX !== s || img.scaleY !== s) {
      img.set({ scaleX: s, scaleY: s });
    }
    img.setCoords();
  }

  bindCanvasEvents() {
    this.canvas.on("object:scaling", (opt) => {
      if (opt.target !== this.photoImage) return;
      const scale = Math.max(opt.target.scaleX, opt.target.scaleY);
      opt.target.set({ scaleX: scale, scaleY: scale });
      this.normalizePhotoScale(this.photoImage);
    });
  }

  bindTouchPinch() {
    const el = this.canvas.upperCanvasEl;
    if (!el) return;

    const getDistance = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    el.addEventListener("touchstart", (e) => {
      if (!this.photoImage || e.touches.length !== 2) return;
      e.preventDefault();
      const [t1, t2] = e.touches;
      this.pinchState = {
        startDist: getDistance(t1, t2) || 1,
        startScale: this.photoImage.scaleX
      };
      this.canvas.setActiveObject(this.photoImage);
    }, { passive: false });

    el.addEventListener("touchmove", (e) => {
      if (!this.photoImage || !this.pinchState || e.touches.length !== 2) return;
      e.preventDefault();
      const [t1, t2] = e.touches;
      const dist = getDistance(t1, t2);
      const nextScale = this.pinchState.startScale * (dist / this.pinchState.startDist);
      this.photoImage.set({ scaleX: nextScale, scaleY: nextScale });
      this.normalizePhotoScale(this.photoImage);
      this.canvas.requestRenderAll();
    }, { passive: false });

    const endPinch = (e) => {
      if (e.touches.length < 2) {
        this.pinchState = null;
      }
    };

    el.addEventListener("touchend", endPinch);
    el.addEventListener("touchcancel", endPinch);
  }

  bindResponsiveFit() {
    const fit = () => {
      if (!this.shellEl || !this.canvas) return;
      const rect = this.shellEl.getBoundingClientRect();
      const availW = Math.max(240, rect.width);
      const availH = Math.max(300, rect.height);
      const scale = Math.min(availW / TOTAL_W, availH / TOTAL_H);
      const cssW = Math.floor(TOTAL_W * scale);
      const cssH = Math.floor(TOTAL_H * scale);
      this.canvas.setDimensions({ width: `${cssW}px`, height: `${cssH}px` }, { cssOnly: true });
    };

    fit();
    this.resizeObserver = new ResizeObserver(fit);
    this.resizeObserver.observe(this.shellEl);
    window.addEventListener("resize", fit);
  }

  async setStudentPhoto(dataUrl, preserveTransform = false, cropMeta = null) {
    const prev = preserveTransform && this.photoImage
      ? {
          left: this.photoImage.left,
          top: this.photoImage.top,
          scale: this.photoImage.scaleX,
          meta: this.photoCropMeta
        }
      : null;

    const img = await loadFabricImage(dataUrl);
    if (this.photoImage) {
      this.canvas.remove(this.photoImage);
    }

    img.set({
      originX: "center",
      originY: "center",
      selectable: true,
      evented: true,
      lockRotation: true,
      hasRotatingPoint: false,
      lockUniScaling: true,
      clipPath: new Rect({
        left: 0,
        top: 0,
        width: CANVAS.width,
        height: CANVAS.height,
        absolutePositioned: true
      }),
      transparentCorners: false,
      cornerColor: "#004aad",
      cornerStrokeColor: "#ffffff",
      cornerSize: 20,
      cornerStyle: "circle",
      borderColor: "#004aad",
      borderScaleFactor: 2
    });

    img.setControlsVisibility({
      ml: false,
      mr: false,
      mt: false,
      mb: false,
      mtr: false,
      tl: true,
      tr: true,
      bl: true,
      br: true
    });

    this.photoImage = img;
    this.photoCropMeta = cropMeta;
    this.canvas.add(img);
    this.enforceLayerOrder();

    if (prev && prev.scale > 0) {
      let nextLeft = prev.left;
      let nextTop = prev.top;
      if (prev.meta && cropMeta) {
        const oldCx = prev.meta.minX + prev.meta.width / 2;
        const oldCy = prev.meta.minY + prev.meta.height / 2;
        const newCx = cropMeta.minX + cropMeta.width / 2;
        const newCy = cropMeta.minY + cropMeta.height / 2;
        nextLeft = prev.left + (newCx - oldCx) * prev.scale;
        nextTop = prev.top + (newCy - oldCy) * prev.scale;
      }
      img.set({
        scaleX: prev.scale,
        scaleY: prev.scale,
        left: nextLeft,
        top: nextTop
      });
      this.normalizePhotoScale(img);
    } else {
      this.resetPhotoPosition();
    }

    this.canvas.setActiveObject(img);
    this.canvas.requestRenderAll();
  }

  resetPhotoPosition() {
    if (!this.photoImage) return;
    const defaultScale = this.getDefaultScale(this.photoImage);
    const scaledH = this.photoImage.height * defaultScale;
    const cx = SAFE_ZONE.left + SAFE_ZONE.width / 2;
    const cy = SAFE_ZONE.top + SAFE_ZONE.height - scaledH / 2;
    this.photoImage.set({
      scaleX: defaultScale,
      scaleY: defaultScale,
      left: cx,
      top: cy
    });
    this.photoImage.setCoords();
    this.canvas.requestRenderAll();
  }

  updateTexts(values) {
    updateDynamicTexts(this.canvas, this.textObjects, values);
  }

  renderCleanDataUrl(multiplier = EXPORT_CONFIG.multiplier, format = EXPORT_CONFIG.format, quality = 0.9) {
    if (!this.canvas) return "";
    const active = this.canvas.getActiveObject();
    this.canvas.discardActiveObject();
    this.canvas.renderAll();

    const dataUrl = this.canvas.toDataURL({
      left: WORKSPACE_PAD,
      top: WORKSPACE_PAD,
      width: CANVAS.width,
      height: CANVAS.height,
      format,
      multiplier,
      quality
    });

    if (active) {
      this.canvas.setActiveObject(active);
      this.canvas.requestRenderAll();
    }
    return dataUrl;
  }

  exportPng(studentName) {
    const dataUrl = this.renderCleanDataUrl(EXPORT_CONFIG.multiplier, EXPORT_CONFIG.format, 1);
    if (!dataUrl) return;

    const slug = (studentName || "siswa")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "siswa";

    const link = document.createElement("a");
    link.download = `${EXPORT_CONFIG.filenamePrefix}-${slug}.png`;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
}
