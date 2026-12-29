/// <reference types="vitest" />
import { resolve } from "node:path";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import { changelogPage } from "./scripts/changelog/vitePlugin";
import { ROUTE_PATTERNS } from "./src/lib/routes";
import { loadAppEnv } from "./vite.env";

export default defineConfig(({ mode }) => {
  const { define } = loadAppEnv(mode, process.cwd());

  return {
    plugins: [react(), changelogPage()],
    build: {
      target: "esnext",
      rollupOptions: {
        input: [
          resolve("index.html"),
          resolve(`.${ROUTE_PATTERNS.changelog}/index.html`),
        ],
      },
    },
    define,
    test: {
      exclude: [
        ...configDefaults.exclude,
        // Run these suites with the Firebase emulators.
        "tests/rules/**",
        "tests/migrations/**",
        "functions/**",
        // Run these suites with `node --test plugin/tests/*.test.mjs`.
        "plugin/tests/*.test.mjs",
      ],
    },
  };
});
