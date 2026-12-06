import { defineConfig } from "vite";

export default defineConfig({
  base: "/static/card-pencapaian/",
  build: {
    outDir: "../static/card-pencapaian",
    emptyOutDir: true
  },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  },
  optimizeDeps: {
    exclude: ["@imgly/background-removal"]
  }
});
