import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const commit = execFileSync('git', ['-c', `safe.directory=${root.replace(/\/$/, '')}`, 'rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

for (const [kind, expected] of [['same', 'current'], ['different', 'available'], ['legacy', 'unknown'], ['offline', 'unknown']] as const) {
  test(`startup version ${kind}: commit matches bundle, status ${expected}, no forced reload`, async ({ page }) => {
    let checks = 0, navigations = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    await page.route('**/index.html', async route => {
      if (route.request().method() !== 'HEAD') return route.continue();
      checks++;
      if (kind === 'offline') return route.abort('failed');
      const etag = kind === 'same' ? `"${commit}"` : kind === 'different' ? `"${'0'.repeat(40)}"` : '"legacy"';
      await route.fulfill({ status: 200, headers: { ETag: etag } });
    });
    await page.goto('/workshops/ru-ru/grade4/russian/trainings/1');
    await expect(page.locator('html')).toHaveAttribute('data-spa-commit', commit);
    await expect(page.locator('html')).toHaveAttribute('data-spa-update', expected);
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    await page.getByRole('textbox', { name: 'Основная мысль текста' }).fill('Работа сохранена в странице');
    await expect(page.getByRole('textbox', { name: 'Основная мысль текста' })).toHaveValue('Работа сохранена в странице');
    expect(checks).toBe(1); expect(navigations).toBe(1);
  });
}
