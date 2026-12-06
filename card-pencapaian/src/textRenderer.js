import { FabricText } from "fabric";
import { TEXT_LAYOUT } from "./config.js";

const measureCanvas = document.createElement("canvas");
const measureCtx = measureCanvas.getContext("2d");

function measureLineWidth(text, fontSize, fontWeight, fontFamily, charSpacing) {
  measureCtx.font = `${fontWeight} ${fontSize}px "${fontFamily}"`;
  const base = measureCtx.measureText(text).width;
  if (!charSpacing || text.length <= 1) return base;
  return base + ((charSpacing / 1000) * fontSize) * (text.length - 1);
}

function splitIntoMaxTwoLines(text, maxWidth, fontSize, cfg) {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return [""];
  if (measureLineWidth(clean, fontSize, cfg.fontWeight, cfg.fontFamily, cfg.charSpacing) <= maxWidth) {
    return [clean];
  }

  const words = clean.split(" ");
  if (words.length === 1) {
    return [clean];
  }

  let bestSplit = null;
  let bestMaxWidth = Infinity;
  let bestBalance = Infinity;

  for (let i = 1; i < words.length; i += 1) {
    const line1 = words.slice(0, i).join(" ");
    const line2 = words.slice(i).join(" ");
    const w1 = measureLineWidth(line1, fontSize, cfg.fontWeight, cfg.fontFamily, cfg.charSpacing);
    const w2 = measureLineWidth(line2, fontSize, cfg.fontWeight, cfg.fontFamily, cfg.charSpacing);
    const widest = Math.max(w1, w2);
    const balance = Math.abs(w1 - w2);
    if (widest < bestMaxWidth || (Math.abs(widest - bestMaxWidth) < 2 && balance < bestBalance)) {
      bestMaxWidth = widest;
      bestBalance = balance;
      bestSplit = [line1, line2];
    }
  }

  return bestSplit || [clean];
}

function fitTextSpec(rawText, cfg) {
  const trimmed = (rawText || "").trim().replace(/\s+/g, " ");
  const formatted = cfg.uppercase ? trimmed.toUpperCase() : trimmed;
  if (!formatted) {
    return { text: "", fontSize: cfg.maxFontSize };
  }

  let fontSize = cfg.maxFontSize;
  let lines = [formatted];

  while (fontSize >= cfg.minFontSize) {
    lines = cfg.maxLines > 1
      ? splitIntoMaxTwoLines(formatted, cfg.maxWidth, fontSize, cfg)
      : [formatted];
    const widest = Math.max(
      ...lines.map((line) => measureLineWidth(line, fontSize, cfg.fontWeight, cfg.fontFamily, cfg.charSpacing))
    );
    if (widest <= cfg.maxWidth) {
      break;
    }
    fontSize -= 1;
  }

  return {
    text: lines.join("\n"),
    fontSize: Math.max(cfg.minFontSize, fontSize)
  };
}

function syncContestSubPosition(textObjects) {
  const contestObj = textObjects.contestName;
  const subObj = textObjects.contestSub;
  const studentObj = textObjects.studentName;
  if (!contestObj || !subObj) return;
  contestObj.initDimensions();
  subObj.initDimensions();
  const contestBottom = contestObj.top + (contestObj.height || 0) / 2;
  const subHalf = (subObj.height || 0) / 2;
  const maxTop = studentObj ? (studentObj.top - (studentObj.height || 44) / 2 - subHalf - 22) : 870;
  const targetTop = Math.min(maxTop, Math.max(660, contestBottom + subHalf + 18));
  subObj.set({ top: targetTop });
  subObj.setCoords();
}

export function createDynamicTexts(canvas, initialValues) {
  const keys = ["contestName", "contestSub", "studentName", "studentClass"];
  const textObjects = {};

  for (const key of keys) {
    const cfg = TEXT_LAYOUT[key];
    const fitted = fitTextSpec(initialValues[key] || "", cfg);
    const textObj = new FabricText(fitted.text, {
      left: cfg.x,
      top: cfg.y,
      originX: "center",
      originY: "center",
      textAlign: "center",
      fontFamily: cfg.fontFamily,
      fontWeight: cfg.fontWeight,
      fontSize: fitted.fontSize,
      lineHeight: cfg.lineHeight,
      charSpacing: cfg.charSpacing,
      fill: cfg.fill,
      selectable: false,
      evented: false,
      objectCaching: false
    });
    textObjects[key] = textObj;
    canvas.add(textObj);
  }

  syncContestSubPosition(textObjects);
  return textObjects;
}

export function updateDynamicTexts(canvas, textObjects, values) {
  for (const [key, textObj] of Object.entries(textObjects)) {
    const cfg = TEXT_LAYOUT[key];
    if (!cfg || !textObj) continue;
    const fitted = fitTextSpec(values[key] || "", cfg);
    textObj.set({
      text: fitted.text,
      fontSize: fitted.fontSize,
      left: cfg.x,
      top: cfg.y
    });
    textObj.initDimensions();
    textObj.setCoords();
  }
  syncContestSubPosition(textObjects);
  canvas.requestRenderAll();
}
