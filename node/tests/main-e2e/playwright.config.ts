import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './src', timeout: 20000, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true },
  webServer: { command: 'pnpm --filter @vprtrainer/main dev', cwd: '../..',
    url: 'http://127.0.0.1:5173', reuseExistingServer: false, timeout: 30000,
    gracefulShutdown: { signal: 'SIGINT', timeout: 5000 } }
});
