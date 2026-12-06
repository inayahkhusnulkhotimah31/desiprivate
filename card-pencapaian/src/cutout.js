import { preload, removeBackground } from "@imgly/background-removal";

const MAX_INPUT_DIMENSION = 1440;
let preloadPromise = null;

function getRemovalOptions(onProgress) {
  const opts = {
    model: "isnet_fp16",
    device: typeof navigator !== "undefined" && navigator.gpu ? "gpu" : "cpu",
    rescale: true,
    proxyToWorker: true,
    output: {
      format: "image/png",
      quality: 1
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
      "image/png"
    );
  });

  return { originalCanvas, blob, width, height };
}

function cleanCutoutAlphaMatte(canvas) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const low = 24;
  const high = 236;
  const span = high - low;

  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    if (a <= low) {
      d[i] = 0;
    } else if (a >= high) {
      d[i] = 255;
    } else {
      d[i] = Math.round(((a - low) / span) * 255);
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

export function trimCanvasToDataUrl(srcCanvas, alphaThreshold = 32) {
  const { width, height } = srcCanvas;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const imgData = srcCtx.getImageData(0, 0, width, height);
  const { data } = imgData;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x * 4 + 3;
      const alpha = data[idx];
      if (alpha <= 18) {
        data[idx] = 0;
        continue;
      }
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  srcCtx.putImageData(imgData, 0, 0);

  if (maxX < minX || maxY < minY) {
    return {
      dataUrl: srcCanvas.toDataURL("image/png"),
      width,
      height,
      minX: 0,
      minY: 0,
      srcWidth: width,
      srcHeight: height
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
    height: cropH,
    minX,
    minY,
    srcWidth: width,
    srcHeight: height
  };
}

export async function removeAndTrimBackground(file, onProgress) {
  const report = (label, ratio) => {
    if (typeof onProgress === "function") {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
      onProgress(label, Math.round(clamped * 100));
    }
  };

  report("Menyiapkan foto...", 0.08);
  const { originalCanvas, blob, width, height } = await prepareInputCanvasAndBlob(file);

  report("Menghapus background...", 0.16);
  const progressHandler = (key, current, total) => {
    const fraction = total > 0 ? current / total : 0;
    if (key && key.includes("fetch")) {
      report("Memuat model AI...", 0.16 + fraction * 0.36);
    } else {
      report("Menghapus background...", 0.52 + fraction * 0.38);
    }
  };

  let cutoutBlob;
  try {
    cutoutBlob = await removeBackground(blob, getRemovalOptions(progressHandler));
  } catch (_) {
    const cpuOpts = { ...getRemovalOptions(progressHandler), device: "cpu" };
    cutoutBlob = await removeBackground(blob, cpuOpts);
  }

  report("Merapikan tepi...", 0.93);
  const cutoutImg = await loadImageFromBlob(cutoutBlob);
  const workingCanvas = document.createElement("canvas");
  workingCanvas.width = width;
  workingCanvas.height = height;
  const workCtx = workingCanvas.getContext("2d", { willReadFrequently: true });
  workCtx.drawImage(cutoutImg, 0, 0, width, height);
  cleanCutoutAlphaMatte(workingCanvas);

  const trimmed = trimCanvasToDataUrl(workingCanvas);
  report("Selesai", 1);

  return {
    ...trimmed,
    originalCanvas,
    workingCanvas
  };
}
