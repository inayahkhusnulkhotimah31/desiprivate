import { trimCanvasToDataUrl } from "./cutout.js";

const MAX_UNDO = 15;

export class BrushEditor {
  constructor(elements, onApply) {
    this.el = elements;
    this.onApply = onApply;
    this.mode = "erase";
    this.brushSize = 40;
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
    if (e.pointerType === "touch") {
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
      ctx.drawImage(
        this.maskCanvas,
        Math.max(0, Math.floor(x - radius - 1)),
        Math.max(0, Math.floor(y - radius - 1)),
        Math.ceil(radius * 2 + 2),
        Math.ceil(radius * 2 + 2),
        Math.max(0, Math.floor(x - radius - 1)),
        Math.max(0, Math.floor(y - radius - 1)),
        Math.ceil(radius * 2 + 2),
        Math.ceil(radius * 2 + 2)
      );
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

    this.el.sizeRange.addEventListener("input", () => {
      this.brushSize = Number(this.el.sizeRange.value) || 40;
      this.el.sizeValue.textContent = `${this.brushSize}px`;
    });

    this.el.canvas.addEventListener("pointerdown", (e) => {
      if (!this.workingCanvas) return;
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
      this.updateCursor(e);
      if (!this.drawing || !this.lastPoint) return;
      e.preventDefault();
      const pt = this.getCanvasPoint(e);
      this.paintSegment(this.lastPoint, pt);
      this.lastPoint = pt;
    });

    const stopDrawing = () => {
      this.drawing = false;
      this.lastPoint = null;
      this.el.cursor.classList.remove("is-painting");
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
