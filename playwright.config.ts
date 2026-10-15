import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  use: { trace: "retain-on-failure" },
  webServer: {
    command: "npm run portal",
    url: "http://localhost:3000/portal/patient",
    reuseExistingServer: true
  }
});
