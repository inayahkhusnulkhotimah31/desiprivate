export const CANVAS = {
  width: 1280,
  height: 1600
};

export const ASSETS = {
  background: "./assets/background.png?v=3",
  foreground: "./assets/foreground.png"
};

export const SAFE_ZONE = {
  left: 108,
  top: 430,
  width: 532,
  height: 770
};

export const PHOTO_LIMITS = {
  minHeightRatio: 0.55,
  maxHeightRatio: 0.85,
  defaultHeightRatio: 0.7
};

export const SNAP = {
  threshold: 8,
  color: "#FFD400",
  lineWidth: 1
};

export const FONTS_TO_LOAD = [
  '700 107px "Poppins"',
  '700 44px "League Spartan"',
  '400 44px "Montserrat"'
];

export const TEXT_LAYOUT = {
  contestName: {
    x: 801,
    y: 662,
    maxWidth: 648,
    maxFontSize: 106,
    minFontSize: 38,
    maxLines: 2,
    lineHeight: 0.95,
    fontFamily: "Poppins",
    fontWeight: 700,
    fill: "#004aad",
    charSpacing: 0,
    uppercase: true
  },
  contestSub: {
    x: 813,
    y: 804,
    maxWidth: 640,
    maxFontSize: 34,
    minFontSize: 20,
    maxLines: 1,
    lineHeight: 1,
    fontFamily: "League Spartan",
    fontWeight: 700,
    fill: "#0369cd",
    charSpacing: 20,
    uppercase: true
  },
  studentName: {
    x: 812,
    y: 954,
    maxWidth: 726,
    maxFontSize: 44,
    minFontSize: 22,
    maxLines: 1,
    lineHeight: 0.99,
    fontFamily: "League Spartan",
    fontWeight: 700,
    fill: "#004aad",
    charSpacing: 20,
    uppercase: true
  },
  studentClass: {
    x: 812,
    y: 1004,
    maxWidth: 726,
    maxFontSize: 44,
    minFontSize: 22,
    maxLines: 1,
    lineHeight: 0.99,
    fontFamily: "Montserrat",
    fontWeight: 400,
    fill: "#004aad",
    charSpacing: 20,
    uppercase: false
  }
};

export const EXPORT_CONFIG = {
  format: "png",
  multiplier: 2,
  filenamePrefix: "card-pencapaian"
};
