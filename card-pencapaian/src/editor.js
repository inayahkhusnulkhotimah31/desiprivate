import { Canvas, FabricImage } from "fabric";
import { ASSETS, CANVAS, EXPORT_CONFIG, PHOTO_LIMITS, SAFE_ZONE, SNAP } from "./config.js";
import { createDynamicTexts, updateDynamicTexts } from "./textRenderer.js";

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
    this.textObjects = {};
    this.snapState = { vertical: false, horizontal: false };
    this.pinchState = null;
    this.resizeObserver = null;
  }

  async init() {
    this.canvas = new Canvas(this.canvasEl, {
      width: CANVAS.width,
      height: CANVAS.height,
      preserveObjectStacking: true,
      selection: false,
      uniformScaling: true,
      backgroundColor: "transparent"
    });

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

  getScaleBounds(img) {
    const rawH = img.height || 1;
    const rawW = img.width || 1;
    const minByH = (SAFE_ZONE.height * PHOTO_LIMITS.minHeightRatio) / rawH;
    const maxByH = (SAFE_ZONE.height * PHOTO_LIMITS.maxHeightRatio) / rawH;
    const maxByW = SAFE_ZONE.width / rawW;
    const maxScale = Math.min(maxByH, maxByW);
    const minScale = Math.min(minByH, maxScale);
    const defaultScale = Math.max(
      minScale,
      Math.min(maxScale, (SAFE_ZONE.height * PHOTO_LIMITS.defaultHeightRatio) / rawH)
    );
    return { minScale, maxScale, defaultScale };
  }

  clampPhoto(img, applySnap = false) {
    if (!img) return;
    const { minScale, maxScale } = this.getScaleBounds(img);
    const clampedScale = Math.max(minScale, Math.min(maxScale, img.scaleY || img.scaleX || minScale));
    if (img.scaleX !== clampedScale || img.scaleY !== clampedScale) {
      img.set({ scaleX: clampedScale, scaleY: clampedScale });
    }

    const halfW = (img.width * clampedScale) / 2;
    const halfH = (img.height * clampedScale) / 2;
    const minCx = SAFE_ZONE.left + halfW;
    const maxCx = SAFE_ZONE.left + SAFE_ZONE.width - halfW;
    const minCy = SAFE_ZONE.top + halfH;
    const maxCy = SAFE_ZONE.top + SAFE_ZONE.height - halfH;

    let cx = Math.max(minCx, Math.min(maxCx, img.left));
    let cy = Math.max(minCy, Math.min(maxCy, img.top));

    this.snapState.vertical = false;
    this.snapState.horizontal = false;

    if (applySnap) {
      const canvasCenterX = CANVAS.width / 2;
      const canvasCenterY = CANVAS.height / 2;

      if (Math.abs(cx - canvasCenterX) <= SNAP.threshold && canvasCenterX >= minCx && canvasCenterX <= maxCx) {
        cx = canvasCenterX;
        this.snapState.vertical = true;
      } else if (Math.abs((cx + halfW) - canvasCenterX) <= SNAP.threshold && (canvasCenterX - halfW) >= minCx && (canvasCenterX - halfW) <= maxCx) {
        cx = canvasCenterX - halfW;
        this.snapState.vertical = true;
      }

      if (Math.abs(cy - canvasCenterY) <= SNAP.threshold && canvasCenterY >= minCy && canvasCenterY <= maxCy) {
        cy = canvasCenterY;
        this.snapState.horizontal = true;
      }
    }

    img.set({ left: cx, top: cy });
    img.setCoords();
  }

  clearGuides() {
    if (!this.snapState.vertical && !this.snapState.horizontal) return;
    this.snapState.vertical = false;
    this.snapState.horizontal = false;
    this.canvas.requestRenderAll();
  }

  drawSnapGuides() {
    const ctx = this.canvas.contextTop;
    if (!ctx) return;
    if (!this.snapState.vertical && !this.snapState.horizontal) return;

    const retina = this.canvas.getRetinaScaling();
    ctx.save();
    ctx.scale(retina, retina);
    ctx.strokeStyle = SNAP.color;
    ctx.lineWidth = SNAP.lineWidth;

    if (this.snapState.vertical) {
      const x = Math.round(CANVAS.width / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS.height);
      ctx.stroke();
    }

    if (this.snapState.horizontal) {
      const y = Math.round(CANVAS.height / 2) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS.width, y);
      ctx.stroke();
    }

    ctx.restore();
  }

  bindCanvasEvents() {
    this.canvas.on("object:moving", (opt) => {
      if (opt.target !== this.photoImage) return;
      this.clampPhoto(this.photoImage, true);
    });

    this.canvas.on("object:scaling", (opt) => {
      if (opt.target !== this.photoImage) return;
      const scale = Math.max(opt.target.scaleX, opt.target.scaleY);
      opt.target.set({ scaleX: scale, scaleY: scale });
      this.clampPhoto(this.photoImage, false);
    });

    this.canvas.on("object:modified", () => {
      this.clearGuides();
    });

    this.canvas.on("mouse:up", () => {
      this.clearGuides();
    });

    this.canvas.on("selection:cleared", () => {
      this.clearGuides();
    });

    this.canvas.on("after:render", () => {
      this.drawSnapGuides();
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
      this.clampPhoto(this.photoImage, false);
      this.canvas.requestRenderAll();
    }, { passive: false });

    const endPinch = (e) => {
      if (e.touches.length < 2) {
        this.pinchState = null;
      }
      if (e.touches.length === 0) {
        this.clearGuides();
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
      const scale = Math.min(availW / CANVAS.width, availH / CANVAS.height);
      const cssW = Math.floor(CANVAS.width * scale);
      const cssH = Math.floor(CANVAS.height * scale);
      this.canvas.setDimensions({ width: `${cssW}px`, height: `${cssH}px` }, { cssOnly: true });
    };

    fit();
    this.resizeObserver = new ResizeObserver(fit);
    this.resizeObserver.observe(this.shellEl);
    window.addEventListener("resize", fit);
  }

  async setStudentPhoto(dataUrl, preserveTransform = false) {
    const prev = preserveTransform && this.photoImage
      ? {
          left: this.photoImage.left,
          top: this.photoImage.top,
          heightPx: this.photoImage.height * this.photoImage.scaleY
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
      transparentCorners: false,
      cornerColor: "#004aad",
      cornerStrokeColor: "#ffffff",
      cornerSize: 18,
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
    this.canvas.add(img);
    this.enforceLayerOrder();

    if (prev && img.height > 0) {
      const nextScale = prev.heightPx / img.height;
      img.set({
        scaleX: nextScale,
        scaleY: nextScale,
        left: prev.left,
        top: prev.top
      });
      this.clampPhoto(img, false);
    } else {
      this.resetPhotoPosition();
    }

    this.canvas.setActiveObject(img);
    this.canvas.requestRenderAll();
  }

  resetPhotoPosition() {
    if (!this.photoImage) return;
    const { defaultScale } = this.getScaleBounds(this.photoImage);
    const scaledH = this.photoImage.height * defaultScale;
    const cx = SAFE_ZONE.left + SAFE_ZONE.width / 2;
    const cy = SAFE_ZONE.top + SAFE_ZONE.height - scaledH / 2;
    this.photoImage.set({
      scaleX: defaultScale,
      scaleY: defaultScale,
      left: cx,
      top: cy
    });
    this.clampPhoto(this.photoImage, false);
    this.clearGuides();
    this.canvas.requestRenderAll();
  }

  updateTexts(values) {
    updateDynamicTexts(this.canvas, this.textObjects, values);
  }

  renderCleanDataUrl(multiplier = EXPORT_CONFIG.multiplier, format = EXPORT_CONFIG.format, quality = 0.9) {
    if (!this.canvas) return "";
    const active = this.canvas.getActiveObject();
    this.clearGuides();
    this.canvas.discardActiveObject();
    this.canvas.renderAll();

    const dataUrl = this.canvas.toDataURL({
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
