import { defineConfig } from "@playwright/test"

const origin = "http://127.0.0.1:4173"

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.e2e.ts",
  use: {
    baseURL: origin,
    channel: "chromium",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run build:strict && npm run dev -- --host 127.0.0.1 --port 4173 --strictPort",
    url: origin,
  },
})
