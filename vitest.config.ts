import path from "node:path";
import react from "@vitejs/plugin-react-swc";
import { defineConfig } from "vitest/config";

const alias = {
  "@": path.resolve(__dirname, "client"),
  "@shared": path.resolve(__dirname, "shared"),
};

export default defineConfig({
  plugins: [react()],
  resolve: { alias },
  test: {
    env: {
      VITEST: "true",
      ATHLETE_HUB_TEST_MODE: "1",
    },
    projects: [
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "node",
          include: [
            "api/**/*.test.ts",
            "api/**/*.integration.test.ts",
            "tests/unit/**/*.spec.ts",
            "tests/smoke/**/*.spec.ts",
            "client/**/*.spec.ts",
          ],
          environment: "node",
          setupFiles: ["tests/setup.ts"],
          // TiDB under parallel integration load is often >5s/request.
          testTimeout: 20_000,
          hookTimeout: 90_000,
          fileParallelism: true,
          // 4 files at once, same as groundwork / optimum-credit. Safe here: real-DB suites use
          // createIntegrationTestPool (2 connections → 8 max) and only touch their own rows by id;
          // everything else runs on the in-memory ScenarioDb, one fork per file.
          maxWorkers: 4,
          pool: "forks",
          sequence: { groupOrder: 0 },
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "jsdom",
          include: [
            "tests/**/*.spec.tsx",
            "tests/integration/**/*.spec.tsx",
            "client/**/*.spec.tsx",
          ],
          environment: "jsdom",
          setupFiles: ["client/test/setup.ts"],
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});
