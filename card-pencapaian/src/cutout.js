import { removeBackground } from "@imgly/background-removal";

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

function trimTransparentPadding(image, alphaThreshold = 10) {
  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = image.naturalWidth || image.width;
  srcCanvas.height = image.naturalHeight || image.height;
  const srcCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  srcCtx.drawImage(image, 0, 0);

  const { width, height } = srcCanvas;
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

  report("Menyiapkan model...", 0.05);

  const cutoutBlob = await removeBackground(file, {
    progress: (key, current, total) => {
      const fraction = total > 0 ? current / total : 0;
      if (key && key.includes("fetch")) {
        report("Mengunduh model AI...", 0.05 + fraction * 0.45);
      } else {
        report("Menghapus background...", 0.5 + fraction * 0.4);
      }
    }
  });

  report("Merapikan tepi transparan...", 0.94);
  const image = await loadImageFromBlob(cutoutBlob);
  const trimmed = trimTransparentPadding(image);
  report("Selesai", 1);

  return trimmed;
}
