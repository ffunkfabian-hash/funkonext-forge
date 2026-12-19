import { defineConfig } from "vitest/config";
import path from "node:path";

const root = path.resolve(import.meta.dirname);

export default defineConfig({
  resolve: {
    alias: {
      "@funkonext/contracts": path.join(root, "packages/contracts/src/index.ts"),
      "@funkonext/geometry": path.join(root, "packages/geometry/src/index.ts"),
      "@funkonext/core": path.join(root, "packages/core/src/index.ts"),
      "@funkonext/ui": path.join(root, "packages/ui/src/index.ts"),
      "@funkonext/module-labels": path.join(root, "packages/modules/labels/src/index.ts"),
      "@funkonext/module-spare-parts": path.join(root, "packages/modules/spare-parts/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
