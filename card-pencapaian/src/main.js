import "@fontsource/poppins/700.css";
import "@fontsource/league-spartan/700.css";
import "@fontsource/montserrat/400.css";
import "./style.css";

import { FONTS_TO_LOAD } from "./config.js";
import { removeAndTrimBackground } from "./cutout.js";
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
const resetPosBtn = document.getElementById("resetPosBtn");
const downloadBtn = document.getElementById("downloadBtn");
const statusText = document.getElementById("statusText");
const canvasEl = document.getElementById("cardCanvas");
const canvasShell = document.getElementById("canvasShell");

function readFormValues() {
  return {
    contestName: contestNameInput.value,
    contestSub: contestSubInput.value,
    studentName: studentNameInput.value,
    studentClass: studentClassInput.value
  };
}

function setStatus(msg, isError = false) {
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
  await loadLocalFonts();

  const editor = new CardEditor(canvasEl, canvasShell, readFormValues());
  await editor.init();
  setStatus("Siap. Unggah foto siswa untuk memulai.");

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
    setProgress(true, "Memulai penghapusan background...", 2);

    try {
      const trimmed = await removeAndTrimBackground(file, (label, pct) => {
        setProgress(true, label, pct);
      });
      await editor.setStudentPhoto(trimmed.dataUrl);
      resetPosBtn.disabled = false;
      setStatus("Foto terpasang. Geser atau tarik sudut untuk mengatur ukuran.");
    } catch (err) {
      setStatus(`Gagal memproses foto: ${err?.message || "kesalahan tidak diketahui"}`, true);
    } finally {
      processing = false;
      window.setTimeout(() => setProgress(false), 600);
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

  resetPosBtn.addEventListener("click", () => {
    editor.resetPhotoPosition();
    setStatus("Posisi foto dikembalikan ke default.");
  });

  downloadBtn.addEventListener("click", () => {
    editor.exportPng(studentNameInput.value);
    setStatus("PNG 2x berhasil diunduh.");
  });
}

bootstrap().catch((err) => {
  setStatus(`Gagal memuat aplikasi: ${err?.message || "kesalahan tidak diketahui"}`, true);
});
