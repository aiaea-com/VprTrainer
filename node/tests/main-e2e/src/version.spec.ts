import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const commit = execFileSync('git', ['-c', `safe.directory=${root.replace(/\/$/, '')}`, 'rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();

for (const [kind, expected] of [['same', 'current'], ['different', 'available'], ['legacy', 'unknown'], ['offline', 'unknown']] as const) {
  test(`startup version ${kind}: bounded refresh and correct status`, async ({ page }) => {
    let checks = 0, navigations = 0;
    page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++; });
    await page.route('**/index.html', async route => {
      if (route.request().method() !== 'HEAD') return route.continue();
      checks++;
      if (kind === 'offline') return route.abort('failed');
      const etag = kind === 'same' ? `"${commit}"` : kind === 'different' ? `"${'0'.repeat(40)}"` : '"legacy"';
      await route.fulfill({ status: 200, headers: { ETag: etag } });
    });
    // Isolate startup behavior from independently inspected API release markers.
    await page.route('**/api/tests/*', async route => {
      const response = await route.fetch();
      const headers = { ...response.headers() }; delete headers.etag;
      await route.fulfill({ response, headers });
    });
    await page.goto('/workshops/ru-ru/grade4/russian/trainings/1');
    await expect.poll(() => checks).toBe(kind === 'different' ? 2 : 1);
    await expect(page.locator('html')).toHaveAttribute('data-spa-commit', commit);
    await expect(page.locator('html')).toHaveAttribute('data-spa-update', expected);
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    await page.getByRole('textbox', { name: 'Основная мысль текста' }).fill('Работа в странице');
    await expect(page.getByRole('textbox', { name: 'Основная мысль текста' })).toHaveValue('Работа в странице');
    expect(navigations).toBe(kind === 'different' ? 2 : 1);
    expect(checks).toBe(kind === 'different' ? 2 : 1); // task navigation adds no HEAD
  });
}

for (const status of [200, 503]) {
  test(`API ${status} differing release triggers one reload and survives repeated mismatch`, async ({ page }) => {
    let mismatch = false, navigations = 0, heads = 0, apis = 0;
    page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++; });
    await page.route('**/index.html', async route => {
      if (route.request().method() !== 'HEAD') return route.continue();
      heads++; await route.fulfill({ status: 200, headers: { ETag: `"${commit}"` } });
    });
    await page.route('**/api/tests/*', async route => {
      apis++;
      if (mismatch && status === 503) return route.fulfill({ status: 503, contentType: 'application/problem+json', headers: { ETag: `"${'0'.repeat(40)}"` }, body: '{}' });
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), etag: `"${mismatch ? '0'.repeat(40) : commit}"` } });
    });
    await page.goto('/workshops/ru-ru/grade4/russian/trainings/1');
    await expect(page.locator('html')).toHaveAttribute('data-spa-update', 'current');
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    await page.getByRole('textbox', { name: 'Основная мысль текста' }).fill('Несохранённая работа');
    mismatch = true;
    await page.getByRole('combobox', { name: 'Программа' }).selectOption('road');
    await expect.poll(() => navigations).toBe(2);
    await expect.poll(() => apis).toBe(3);
    await expect(page.locator('html')).toHaveAttribute('data-spa-update', 'available');
    expect(heads).toBe(2); // startup for each real page load, not SPA navigation
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('vprtrainer.spaReload')!).targets)).toContain('0'.repeat(40));
  });
}

test('API missing or malformed release tags never refresh; route/task navigation makes no extra HEAD', async ({ page }) => {
  let heads = 0, navigations = 0;
  page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++; });
  await page.route('**/index.html', async route => {
    if (route.request().method() !== 'HEAD') return route.continue();
    heads++; await route.fulfill({ status: 200, headers: { ETag: `"${commit}"` } });
  });
  await page.route('**/api/tests/*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), etag: '"not-a-commit"' } });
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Откуда берётся радуга', exact: true }).click();
  await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Основная мысль текста' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-spa-update', 'current');
  expect(heads).toBe(1); expect(navigations).toBe(1);
});
