import { trimCanvasToDataUrl } from "./cutout.js";

const MAX_UNDO = 15;

export class BrushEditor {
  constructor(elements, onApply) {
    this.el = elements;
    this.onApply = onApply;
    this.mode = "erase";
    this.brushSize = 36;
    this.originalCanvas = null;
    this.workingCanvas = null;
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
    const diameter = Math.max(8, this.brushSize * this.displayScale);
    this.el.cursor.style.width = `${diameter}px`;
    this.el.cursor.style.height = `${diameter}px`;
    this.el.cursor.style.left = `${e.clientX - stageRect.left}px`;
    this.el.cursor.style.top = `${e.clientY - stageRect.top}px`;
    this.el.cursor.hidden = false;
  }

  paintDab(x, y) {
    const ctx = this.workingCanvas.getContext("2d", { willReadFrequently: true });
    const radius = this.brushSize / 2;

    if (this.mode === "erase") {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(this.originalCanvas, 0, 0);
      ctx.restore();
    }
  }

  paintSegment(p1, p2) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1, this.brushSize * 0.22);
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
      this.brushSize = Number(this.el.sizeRange.value) || 36;
      this.el.sizeValue.textContent = `${this.brushSize}px`;
    });

    this.el.canvas.addEventListener("pointerdown", (e) => {
      if (!this.workingCanvas) return;
      e.preventDefault();
      this.el.canvas.setPointerCapture(e.pointerId);
      this.pushUndoSnapshot();
      this.drawing = true;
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
