import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");

export default defineConfig({
  // The JSX runtime of our own translates texts while drawing (packages/ui/src/i18n)
  plugins: [react({ jsxImportSource: "@funkonext/i18n" })],
  resolve: {
    alias: {
      "@funkonext/i18n/jsx-runtime": path.join(root, "packages/ui/src/i18n/jsx-runtime.ts"),
      "@funkonext/i18n/jsx-dev-runtime": path.join(root, "packages/ui/src/i18n/jsx-dev-runtime.ts"),
      "@funkonext/contracts": path.join(root, "packages/contracts/src/index.ts"),
      "@funkonext/ui/primitives": path.join(root, "packages/ui/src/primitives.tsx"),
      "@funkonext/ui/editor": path.join(root, "packages/ui/src/EditorShell.tsx"),
      "@funkonext/ui": path.join(root, "packages/ui/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3081",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "vendor-three";
          if (id.includes("node_modules/react")) return "vendor-react";
        },
      },
    },
  },
});
