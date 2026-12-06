import { preload, removeBackground } from "@imgly/background-removal";

const MAX_INPUT_DIMENSION = 1024;
let preloadPromise = null;

function getRemovalOptions(onProgress) {
  const opts = {
    model: "isnet_quint8",
    device: typeof navigator !== "undefined" && navigator.gpu ? "gpu" : "cpu",
    rescale: true,
    proxyToWorker: true,
    output: {
      format: "image/png",
      quality: 0.9
    }
  };
  if (typeof onProgress === "function") {
    opts.progress = onProgress;
  }
  return opts;
}

export function warmBackgroundModel() {
  if (!preloadPromise) {
    preloadPromise = preload(getRemovalOptions()).catch(() => {
      preloadPromise = null;
    });
  }
  return preloadPromise;
}

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function prepareInputCanvasAndBlob(file) {
  const img = await loadImageFromBlob(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const longest = Math.max(srcW, srcH);
  const scale = longest > MAX_INPUT_DIMENSION ? MAX_INPUT_DIMENSION / longest : 1;
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const originalCanvas = document.createElement("canvas");
  originalCanvas.width = width;
  originalCanvas.height = height;
  const ctx = originalCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise((resolve, reject) => {
    originalCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Gagal menyiapkan gambar"))),
      "image/jpeg",
      0.92
    );
  });

  return { originalCanvas, blob, width, height };
}

export function trimCanvasToDataUrl(srcCanvas, alphaThreshold = 10) {
  const { width, height } = srcCanvas;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const { data } = srcCtx.getImageData(0, 0, width, height);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const alpha = data[rowOffset + x * 4 + 3];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      dataUrl: srcCanvas.toDataURL("image/png"),
      width,
      height
    };
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = cropW;
  outCanvas.height = cropH;
  const outCtx = outCanvas.getContext("2d");
  outCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

  return {
    dataUrl: outCanvas.toDataURL("image/png"),
    width: cropW,
    height: cropH
  };
}

export async function removeAndTrimBackground(file, onProgress) {
  const report = (label, ratio) => {
    if (typeof onProgress === "function") {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
      onProgress(label, Math.round(clamped * 100));
    }
  };

  report("Mengoptimalkan foto...", 0.08);
  const { originalCanvas, blob, width, height } = await prepareInputCanvasAndBlob(file);

  report("Menghapus background...", 0.18);
  const progressHandler = (key, current, total) => {
    const fraction = total > 0 ? current / total : 0;
    if (key && key.includes("fetch")) {
      report("Memuat model cepat...", 0.18 + fraction * 0.37);
    } else {
      report("Menghapus background...", 0.55 + fraction * 0.35);
    }
  };

  let cutoutBlob;
  try {
    cutoutBlob = await removeBackground(blob, getRemovalOptions(progressHandler));
  } catch (_) {
    const cpuOpts = { ...getRemovalOptions(progressHandler), device: "cpu" };
    cutoutBlob = await removeBackground(blob, cpuOpts);
  }

  report("Merapikan tepi transparan...", 0.94);
  const cutoutImg = await loadImageFromBlob(cutoutBlob);
  const workingCanvas = document.createElement("canvas");
  workingCanvas.width = width;
  workingCanvas.height = height;
  const workCtx = workingCanvas.getContext("2d", { willReadFrequently: true });
  workCtx.drawImage(cutoutImg, 0, 0, width, height);

  const trimmed = trimCanvasToDataUrl(workingCanvas);
  report("Selesai", 1);

  return {
    ...trimmed,
    originalCanvas,
    workingCanvas
  };
}
