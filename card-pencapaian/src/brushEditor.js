import { trimCanvasToDataUrl } from "./cutout.js";

const MAX_UNDO = 15;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

export class BrushEditor {
  constructor(elements, onApply) {
    this.el = elements;
    this.onApply = onApply;
    this.mode = "erase";
    this.brushSize = 200;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.spaceDown = false;
    this.panning = false;
    this.panStart = null;
    this.pinchState = null;
    this.originalCanvas = null;
    this.workingCanvas = null;
    this.maskCanvas = document.createElement("canvas");
    this.snapshotBeforeOpen = null;
    this.undoStack = [];
    this.drawing = false;
    this.lastPoint = null;
    this.displayScale = 1;
    this.bindEvents();
  }

  open(originalCanvas, workingCanvas) {
    if (!originalCanvas || !workingCanvas) return;
    this.originalCanvas = originalCanvas;
    this.workingCanvas = workingCanvas;
    this.maskCanvas.width = workingCanvas.width;
    this.maskCanvas.height = workingCanvas.height;

    const workCtx = workingCanvas.getContext("2d", { willReadFrequently: true });
    this.snapshotBeforeOpen = workCtx.getImageData(0, 0, workingCanvas.width, workingCanvas.height);
    this.undoStack = [];

    this.el.canvas.width = workingCanvas.width;
    this.el.canvas.height = workingCanvas.height;
    this.resetView();
    this.setMode("erase");
    this.el.sizeRange.value = String(this.brushSize);
    this.el.sizeValue.textContent = `${this.brushSize}px`;
    this.el.overlay.hidden = false;
    this.redrawPreview();
    this.updateUndoButton();
    requestAnimationFrame(() => this.updateDisplayScale());
  }

  close() {
    this.el.overlay.hidden = true;
    this.el.cursor.hidden = true;
    this.el.cursor.classList.remove("is-painting");
    this.drawing = false;
    this.panning = false;
    this.pinchState = null;
    this.lastPoint = null;
  }

  cancel() {
    if (this.workingCanvas && this.snapshotBeforeOpen) {
      const ctx = this.workingCanvas.getContext("2d", { willReadFrequently: true });
      ctx.putImageData(this.snapshotBeforeOpen, 0, 0);
    }
    this.close();
  }

  apply() {
    if (!this.workingCanvas) return;
    const trimmed = trimCanvasToDataUrl(this.workingCanvas);
    this.close();
    if (typeof this.onApply === "function") {
      this.onApply(trimmed);
    }
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.applyTransform();
  }

  setZoom(nextZoom) {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom) || 1));
    this.zoom = Math.round(clamped * 100) / 100;
    if (this.zoom <= 1.01) {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
    }
    this.applyTransform();
  }

  applyTransform(animate = false) {
    if (this.el.panLayer) {
      this.el.panLayer.style.transition = animate ? "transform 220ms ease" : "none";
      this.el.panLayer.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
    }
    if (this.el.zoomLabel) {
      this.el.zoomLabel.textContent = `${Math.round(this.zoom * 100)}%`;
    }
    requestAnimationFrame(() => this.updateDisplayScale());
  }

  snapBackIfOutOfBounds() {
    const stageRect = this.el.stage.getBoundingClientRect();
    const canvasRect = this.el.canvas.getBoundingClientRect();
    const baseW = (canvasRect.width || stageRect.width) / (this.zoom || 1);
    const baseH = (canvasRect.height || stageRect.height) / (this.zoom || 1);
    const maxPanX = Math.max(40, (baseW * this.zoom) / 2);
    const maxPanY = Math.max(40, (baseH * this.zoom) / 2);
    if (Math.abs(this.panX) > maxPanX || Math.abs(this.panY) > maxPanY) {
      this.panX = 0;
      this.panY = 0;
      this.applyTransform(true);
    }
  }

  setMode(mode) {
    this.mode = mode === "restore" ? "restore" : "erase";
    this.el.eraseBtn.classList.toggle("is-active", this.mode === "erase");
    this.el.restoreBtn.classList.toggle("is-active", this.mode === "restore");
    this.el.cursor.classList.toggle("is-erase", this.mode === "erase");
    this.el.cursor.classList.toggle("is-restore", this.mode === "restore");
    this.redrawPreview();
  }

  updateDisplayScale() {
    const rect = this.el.canvas.getBoundingClientRect();
    if (rect.width > 0 && this.el.canvas.width > 0) {
      this.displayScale = rect.width / this.el.canvas.width;
    }
  }

  pushUndoSnapshot() {
    if (!this.workingCanvas) return;
    const ctx = this.workingCanvas.getContext("2d", { willReadFrequently: true });
    const snap = ctx.getImageData(0, 0, this.workingCanvas.width, this.workingCanvas.height);
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO) {
      this.undoStack.shift();
    }
    this.updateUndoButton();
  }

  undo() {
    if (!this.workingCanvas || this.undoStack.length === 0) return;
    const prev = this.undoStack.pop();
    const ctx = this.workingCanvas.getContext("2d", { willReadFrequently: true });
    ctx.putImageData(prev, 0, 0);
    this.redrawPreview();
    this.updateUndoButton();
  }

  updateUndoButton() {
    this.el.undoBtn.disabled = this.undoStack.length === 0;
  }

  computeActiveBounds(alphaThreshold = 32) {
    const { width, height } = this.workingCanvas;
    const ctx = this.workingCanvas.getContext("2d", { willReadFrequently: true });
    const { data } = ctx.getImageData(0, 0, width, height);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y += 2) {
      const row = y * width * 4;
      for (let x = 0; x < width; x += 2) {
        if (data[row + x * 4 + 3] > alphaThreshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  redrawPreview() {
    if (!this.workingCanvas) return;
    const ctx = this.el.canvas.getContext("2d");
    ctx.clearRect(0, 0, this.el.canvas.width, this.el.canvas.height);
    if (this.mode === "restore" && this.originalCanvas) {
      ctx.save();
      ctx.globalAlpha = 0.24;
      ctx.drawImage(this.originalCanvas, 0, 0);
      ctx.restore();
    }
    ctx.drawImage(this.workingCanvas, 0, 0);

    const bounds = this.computeActiveBounds();
    if (bounds) {
      const lw = Math.max(1.5, 2 / (this.displayScale || 1));
      const dash = Math.max(6, 8 / (this.displayScale || 1));
      ctx.save();
      ctx.strokeStyle = "#004aad";
      ctx.lineWidth = lw;
      ctx.setLineDash([dash, dash * 0.7]);
      ctx.strokeRect(bounds.x + 0.5, bounds.y + 0.5, bounds.w - 1, bounds.h - 1);
      ctx.setLineDash([]);
      const cs = Math.max(7, 10 / (this.displayScale || 1));
      ctx.fillStyle = "#004aad";
      const corners = [
        [bounds.x, bounds.y],
        [bounds.x + bounds.w, bounds.y],
        [bounds.x, bounds.y + bounds.h],
        [bounds.x + bounds.w, bounds.y + bounds.h]
      ];
      for (const [cx, cy] of corners) {
        ctx.fillRect(cx - cs / 2, cy - cs / 2, cs, cs);
      }
      ctx.restore();
    }
  }

  getCanvasPoint(e) {
    const rect = this.el.canvas.getBoundingClientRect();
    const scaleX = this.el.canvas.width / (rect.width || 1);
    const scaleY = this.el.canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  updateCursor(e) {
    if (e.pointerType === "touch" || this.panning || this.spaceDown) {
      this.el.cursor.hidden = true;
      return;
    }
    const stageRect = this.el.stage.getBoundingClientRect();
    this.updateDisplayScale();
    const diameter = Math.max(10, this.brushSize * this.displayScale);
    this.el.cursor.style.width = `${diameter}px`;
    this.el.cursor.style.height = `${diameter}px`;
    this.el.cursor.style.left = `${e.clientX - stageRect.left}px`;
    this.el.cursor.style.top = `${e.clientY - stageRect.top}px`;
    this.el.cursor.hidden = false;
  }

  paintDab(x, y) {
    const ctx = this.workingCanvas.getContext("2d", { willReadFrequently: true });
    const radius = this.brushSize / 2;
    const inner = radius * 0.68;

    if (this.mode === "erase") {
      const grad = ctx.createRadialGradient(x, y, inner, x, y, radius);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      const mCtx = this.maskCanvas.getContext("2d");
      mCtx.clearRect(x - radius - 2, y - radius - 2, radius * 2 + 4, radius * 2 + 4);
      const grad = mCtx.createRadialGradient(x, y, inner, x, y, radius);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      mCtx.save();
      mCtx.globalCompositeOperation = "source-over";
      mCtx.fillStyle = grad;
      mCtx.beginPath();
      mCtx.arc(x, y, radius, 0, Math.PI * 2);
      mCtx.fill();
      mCtx.globalCompositeOperation = "source-in";
      mCtx.drawImage(this.originalCanvas, 0, 0);
      mCtx.restore();
      const sx = Math.max(0, Math.floor(x - radius - 1));
      const sy = Math.max(0, Math.floor(y - radius - 1));
      const sw = Math.min(this.workingCanvas.width - sx, Math.ceil(radius * 2 + 2));
      const sh = Math.min(this.workingCanvas.height - sy, Math.ceil(radius * 2 + 2));
      if (sw > 0 && sh > 0) {
        ctx.drawImage(this.maskCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
      }
    }
  }

  paintSegment(p1, p2) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1, this.brushSize * 0.16);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      this.paintDab(p1.x + dx * t, p1.y + dy * t);
    }
    this.redrawPreview();
  }

  bindEvents() {
    this.el.eraseBtn.addEventListener("click", () => this.setMode("erase"));
    this.el.restoreBtn.addEventListener("click", () => this.setMode("restore"));
    this.el.undoBtn.addEventListener("click", () => this.undo());
    this.el.cancelBtn.addEventListener("click", () => this.cancel());
    this.el.applyBtn.addEventListener("click", () => this.apply());

    if (this.el.zoomInBtn) {
      this.el.zoomInBtn.addEventListener("click", () => this.setZoom(this.zoom + 0.35));
    }
    if (this.el.zoomOutBtn) {
      this.el.zoomOutBtn.addEventListener("click", () => this.setZoom(this.zoom - 0.35));
    }
    if (this.el.zoomLabel) {
      this.el.zoomLabel.addEventListener("click", () => this.resetView());
    }

    this.el.sizeRange.addEventListener("input", () => {
      this.brushSize = Number(this.el.sizeRange.value) || 72;
      this.el.sizeValue.textContent = `${this.brushSize}px`;
    });

    this.el.stage.addEventListener("wheel", (e) => {
      if (this.el.overlay.hidden) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      this.setZoom(this.zoom + delta);
    }, { passive: false });

    this.el.stage.addEventListener("touchstart", (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        this.drawing = false;
        this.lastPoint = null;
        const [t1, t2] = e.touches;
        this.pinchState = {
          dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1,
          midX: (t1.clientX + t2.clientX) / 2,
          midY: (t1.clientY + t2.clientY) / 2,
          startZoom: this.zoom,
          startPanX: this.panX,
          startPanY: this.panY
        };
      }
    }, { passive: false });

    this.el.stage.addEventListener("touchmove", (e) => {
      if (e.touches.length === 2 && this.pinchState) {
        e.preventDefault();
        const [t1, t2] = e.touches;
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        this.panX = this.pinchState.startPanX + (midX - this.pinchState.midX);
        this.panY = this.pinchState.startPanY + (midY - this.pinchState.midY);
        this.setZoom(this.pinchState.startZoom * (dist / this.pinchState.dist));
      }
    }, { passive: false });

    this.el.stage.addEventListener("touchend", (e) => {
      if (e.touches.length < 2) {
        this.pinchState = null;
        this.snapBackIfOutOfBounds();
      }
    });

    window.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !this.el.overlay.hidden) {
        this.spaceDown = true;
      }
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") {
        this.spaceDown = false;
      }
    });

    this.el.canvas.addEventListener("pointerdown", (e) => {
      if (!this.workingCanvas || this.pinchState) return;
      if (e.button === 1 || this.spaceDown) {
        e.preventDefault();
        this.panning = true;
        this.panStart = { x: e.clientX, y: e.clientY, panX: this.panX, panY: this.panY };
        this.el.canvas.setPointerCapture(e.pointerId);
        return;
      }
      e.preventDefault();
      this.el.canvas.setPointerCapture(e.pointerId);
      this.pushUndoSnapshot();
      this.drawing = true;
      this.el.cursor.classList.add("is-painting");
      const pt = this.getCanvasPoint(e);
      this.lastPoint = pt;
      this.paintSegment(pt, pt);
      this.updateCursor(e);
    });

    this.el.canvas.addEventListener("pointermove", (e) => {
      if (this.panning && this.panStart) {
        e.preventDefault();
        this.panX = this.panStart.panX + (e.clientX - this.panStart.x);
        this.panY = this.panStart.panY + (e.clientY - this.panStart.y);
        this.applyTransform();
        return;
      }
      this.updateCursor(e);
      if (!this.drawing || !this.lastPoint || this.pinchState) return;
      e.preventDefault();
      const pt = this.getCanvasPoint(e);
      this.paintSegment(this.lastPoint, pt);
      this.lastPoint = pt;
    });

    const stopDrawing = () => {
      const wasPanning = this.panning;
      this.drawing = false;
      this.panning = false;
      this.panStart = null;
      this.lastPoint = null;
      this.el.cursor.classList.remove("is-painting");
      if (wasPanning) {
        this.snapBackIfOutOfBounds();
      }
    };

    this.el.canvas.addEventListener("pointerup", stopDrawing);
    this.el.canvas.addEventListener("pointercancel", stopDrawing);
    this.el.canvas.addEventListener("pointerleave", () => {
      this.el.cursor.hidden = true;
    });

    window.addEventListener("resize", () => {
      if (!this.el.overlay.hidden) {
        this.updateDisplayScale();
      }
    });
  }
}
