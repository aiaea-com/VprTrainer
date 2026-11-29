import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './src', timeout: 20000, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5173', headless: true },
  webServer: [{ command: 'dotnet run --project ../dotnet/launchers/VprTrainer.Api --no-restore --no-launch-profile -- --urls http://127.0.0.1:5080', cwd: '../..',
    url: 'http://127.0.0.1:5080/health/ready', reuseExistingServer: false, timeout: 60000,
    gracefulShutdown: { signal: 'SIGINT', timeout: 5000 } },
    { command: 'pnpm --filter @vprtrainer/main dev', cwd: '../..',
    url: 'http://127.0.0.1:5173', reuseExistingServer: false, timeout: 30000,
    gracefulShutdown: { signal: 'SIGINT', timeout: 5000 } }]
});
