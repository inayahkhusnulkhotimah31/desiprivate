import "@fontsource/poppins/700.css";
import "@fontsource/league-spartan/700.css";
import "@fontsource/montserrat/400.css";
import "./style.css";

import { FONTS_TO_LOAD } from "./config.js";
import { removeAndTrimBackground, warmBackgroundModel } from "./cutout.js";
import { BrushEditor } from "./brushEditor.js";
import { CardEditor } from "./editor.js";

const photoInput = document.getElementById("photoInput");
const uploadZone = document.getElementById("uploadZone");
const uploadTitle = document.getElementById("uploadTitle");
const progressWrap = document.getElementById("progressWrap");
const progressLabel = document.getElementById("progressLabel");
const progressPct = document.getElementById("progressPct");
const progressBar = document.getElementById("progressBar");
const contestNameInput = document.getElementById("contestNameInput");
const contestSubInput = document.getElementById("contestSubInput");
const studentNameInput = document.getElementById("studentNameInput");
const studentClassInput = document.getElementById("studentClassInput");
const brushEditBtn = document.getElementById("brushEditBtn");
const resetPosBtn = document.getElementById("resetPosBtn");
const downloadBtn = document.getElementById("downloadBtn");
const statusText = document.getElementById("statusText");
const canvasEl = document.getElementById("cardCanvas");
const canvasShell = document.getElementById("canvasShell");

const brushEls = {
  overlay: document.getElementById("brushOverlay"),
  stage: document.getElementById("brushStage"),
  panLayer: document.getElementById("brushPanLayer"),
  canvas: document.getElementById("brushCanvas"),
  cursor: document.getElementById("brushCursor"),
  eraseBtn: document.getElementById("brushEraseBtn"),
  restoreBtn: document.getElementById("brushRestoreBtn"),
  sizeRange: document.getElementById("brushSizeRange"),
  sizeValue: document.getElementById("brushSizeValue"),
  zoomInBtn: document.getElementById("brushZoomInBtn"),
  zoomOutBtn: document.getElementById("brushZoomOutBtn"),
  zoomLabel: document.getElementById("brushZoomLabel"),
  undoBtn: document.getElementById("brushUndoBtn"),
  cancelBtn: document.getElementById("brushCancelBtn"),
  applyBtn: document.getElementById("brushApplyBtn")
};

function readFormValues() {
  return {
    contestName: contestNameInput.value,
    contestSub: contestSubInput.value,
    studentName: studentNameInput.value,
    studentClass: studentClassInput.value
  };
}

function setStatus(msg, isError = false) {
  if (!statusText) return;
  statusText.textContent = msg;
  statusText.classList.toggle("is-error", isError);
}

function setProgress(visible, label = "", pct = 0) {
  progressWrap.hidden = !visible;
  progressLabel.textContent = label;
  progressPct.textContent = `${pct}%`;
  progressBar.style.width = `${pct}%`;
}

async function loadLocalFonts() {
  await Promise.all(FONTS_TO_LOAD.map((font) => document.fonts.load(font)));
  await document.fonts.ready;
}

async function bootstrap() {
  setStatus("Memuat font dan template...");
  warmBackgroundModel();
  await loadLocalFonts();

  const editor = new CardEditor(canvasEl, canvasShell, readFormValues());
  await editor.init();
  setStatus("Siap. Unggah foto siswa untuk memulai.");

  let currentOriginalCanvas = null;
  let currentWorkingCanvas = null;

  const brushEditor = new BrushEditor(brushEls, async (trimmed) => {
    await editor.setStudentPhoto(trimmed.dataUrl, true, {
      minX: trimmed.minX,
      minY: trimmed.minY,
      width: trimmed.width,
      height: trimmed.height
    });
    setStatus("Hasil sunting kuas diterapkan.");
  });

  const onTextChange = () => {
    editor.updateTexts(readFormValues());
  };

  for (const input of [contestNameInput, contestSubInput, studentNameInput, studentClassInput]) {
    input.addEventListener("input", onTextChange);
  }

  let processing = false;

  async function handleFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      setStatus("Pilih file gambar (JPG, PNG, atau WebP).", true);
      return;
    }
    if (processing) return;

    processing = true;
    uploadTitle.textContent = file.name;
    setStatus("");
    setProgress(true, "Memulai penghapusan background...", 4);

    try {
      const result = await removeAndTrimBackground(file, (label, pct) => {
        setProgress(true, label, pct);
      });
      currentOriginalCanvas = result.originalCanvas;
      currentWorkingCanvas = result.workingCanvas;
      await editor.setStudentPhoto(result.dataUrl, false, {
        minX: result.minX,
        minY: result.minY,
        width: result.width,
        height: result.height
      });
      brushEditBtn.disabled = false;
      resetPosBtn.disabled = false;
      setStatus("Foto terpasang. Tekan Sunting untuk rapikan manual dengan kuas.");
    } catch (err) {
      setStatus(`Gagal memproses foto: ${err?.message || "kesalahan tidak diketahui"}`, true);
    } finally {
      processing = false;
      window.setTimeout(() => setProgress(false), 500);
    }
  }

  uploadZone.addEventListener("click", () => photoInput.click());
  uploadZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      photoInput.click();
    }
  });

  photoInput.addEventListener("change", () => {
    const file = photoInput.files?.[0];
    if (file) handleFile(file);
    photoInput.value = "";
  });

  uploadZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    uploadZone.classList.add("is-dragover");
  });

  uploadZone.addEventListener("dragleave", () => {
    uploadZone.classList.remove("is-dragover");
  });

  uploadZone.addEventListener("drop", (e) => {
    e.preventDefault();
    uploadZone.classList.remove("is-dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  brushEditBtn.addEventListener("click", () => {
    if (!currentOriginalCanvas || !currentWorkingCanvas) return;
    brushEditor.open(currentOriginalCanvas, currentWorkingCanvas);
  });

  resetPosBtn.addEventListener("click", () => {
    editor.resetPhotoPosition();
    setStatus("Posisi foto dikembalikan ke default.");
  });

  const isEmbedded = window.self !== window.top;
  const modeSwitch = document.getElementById("modeSwitch");
  const modeFileBtn = document.getElementById("modeFileBtn");
  const achDescField = document.getElementById("achDescField");
  const achMetaFields = document.getElementById("achMetaFields");
  const achDescInput = document.getElementById("achDescInput");
  const achBadgeInput = document.getElementById("achBadgeInput");
  const achYearInput = document.getElementById("achYearInput");
  if (achYearInput && !achYearInput.value) {
    achYearInput.value = String(new Date().getFullYear());
  }

  if (isEmbedded) {
    if (modeSwitch) modeSwitch.hidden = false;
    if (achDescField) achDescField.hidden = false;
    if (achMetaFields) achMetaFields.hidden = false;
    downloadBtn.textContent = "Simpan";
  } else {
    downloadBtn.textContent = "Download PNG (2x)";
  }

  if (modeFileBtn) {
    modeFileBtn.addEventListener("click", () => {
      window.parent.postMessage(
        {
          type: "DP_SWITCH_TAB",
          tab: "file",
          studentName: studentNameInput.value.trim(),
          desc: achDescInput ? achDescInput.value.trim() : "",
          badge: achBadgeInput ? achBadgeInput.value.trim() : "",
          year: achYearInput ? achYearInput.value.trim() : ""
        },
        window.location.origin
      );
    });
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || msg.type !== "DP_CARD_INIT") return;
    if (msg.studentName) studentNameInput.value = msg.studentName;
    if (msg.contestName) contestNameInput.value = msg.contestName;
    if (typeof msg.desc === "string" && achDescInput) achDescInput.value = msg.desc;
    if (typeof msg.badge === "string" && achBadgeInput && msg.badge) achBadgeInput.value = msg.badge;
    if (typeof msg.year === "string" && achYearInput && msg.year) achYearInput.value = msg.year;
    editor.updateTexts(readFormValues());
  });

  if (achDescInput) {
    achDescInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        downloadBtn.click();
      }
    });
  }

  downloadBtn.addEventListener("click", () => {
    if (isEmbedded) {
      const dataUrl = editor.renderCleanDataUrl(0.6, "jpeg", 0.84);
      window.parent.postMessage(
        {
          type: "DP_CARD_SAVE",
          dataUrl,
          studentName: studentNameInput.value.trim(),
          desc: achDescInput ? achDescInput.value.trim() : "",
          badge: achBadgeInput ? achBadgeInput.value.trim() : "",
          year: achYearInput ? achYearInput.value.trim() : "",
          contestName: contestNameInput.value.trim(),
          contestSub: contestSubInput.value.trim(),
          studentClass: studentClassInput.value.trim()
        },
        window.location.origin
      );
      setStatus("Menyimpan pencapaian...");
    } else {
      editor.exportPng(studentNameInput.value);
      setStatus("PNG 2x berhasil diunduh.");
    }
  });
}

bootstrap().catch((err) => {
  setStatus(`Gagal memuat aplikasi: ${err?.message || "kesalahan tidak diketahui"}`, true);
});
