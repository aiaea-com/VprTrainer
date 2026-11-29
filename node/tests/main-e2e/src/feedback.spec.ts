import { test, expect } from '@playwright/test';

const first = '/workshops/ru-ru/grade4/russian/trainings/1';
test('each word retains exactly one accent through repeated mouse and keyboard changes; task disclaimer absent', async ({ page }) => {
  await page.goto(first);
  const words = page.locator('.letter-word'), letters = words.first().getByRole('button');
  await words.nth(1).getByRole('button').nth(1).click();
  for (const index of [0, 1, 2, 4, 1, 0]) {
    await letters.nth(index).click();
    expect((await words.first().textContent())!.match(/\u0301/g)).toHaveLength(1);
    await expect(words.first().locator('[aria-pressed="true"]')).toHaveCount(1);
  }
  await letters.nth(2).focus(); await page.keyboard.press('Enter');
  await expect(letters.nth(2)).toContainText('\u0301');
  expect((await words.nth(1).textContent())!.match(/\u0301/g)).toHaveLength(1);
  await expect(page.getByText('Правильность не проверяется', { exact: false })).toHaveCount(0);
});

test('landing/intermediate routes never implicitly select a test; placeholders disabled and History/deep links work', async ({ page }) => {
  for (const path of ['/', '/workshops', '/workshops/ru-ru', '/workshops/ru-ru/grade4', '/workshops/ru-ru/grade4/russian', '/workshops/ru-ru/grade4/russian/trainings']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Попробуйте тесты для ВПР' })).toBeVisible();
    await expect(page.getByTestId('test-layout')).toHaveCount(0);
    for (const label of ['Класс', 'Предмет', 'Программа']) await expect(page.getByRole('combobox', { name: label, exact: true }).locator('option[value=""]')).toBeDisabled();
  }
  await page.getByRole('navigation', { name: 'Доступные тренировки' }).getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(first + '$'));
  await expect(page.locator('.letter-word').first()).toHaveAttribute('aria-label', 'радуга');
  await page.getByRole('combobox', { name: 'Программа', exact: true }).selectOption('road');
  await expect(page).toHaveURL(/trainings\/7$/);
  await page.goBack(); await expect(page).toHaveURL(new RegExp(first + '$'));
  await expect(page.getByRole('combobox', { name: 'Программа', exact: true })).toHaveValue('rainbow');
  await page.goForward(); await expect(page).toHaveURL(/trainings\/7$/);
  await page.reload(); await expect(page.getByRole('combobox', { name: 'Программа', exact: true })).toHaveValue('road');
  await page.goto(first.replace(/1$/, '99'));
  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();
  await expect(page.getByTestId('test-layout')).toHaveCount(0);
});

test('all context words are draggable, non-answer words accepted, cross-editor drops and simple JSON work', async ({ page }) => {
  await page.goto(first);
  await page.getByRole('button', { name: 'Задание 5', exact: true }).click();
  const article = page.getByRole('article'), workspace = page.getByRole('region', { name: 'Рабочая область' });
  const source = article.getByRole('button', { name: 'Слово:', exact: false });
  expect(await source.count()).toBeGreaterThan(100);
  await expect(article.locator('.safe-markdown p')).toHaveCount(3);
  await source.first().dragTo(workspace);
  await expect(page.getByTestId('selected-word')).toHaveCount(1);
  // A completely independent same-document component, with no canonical source ID.
  await page.evaluate(() => {
    const button = document.createElement('button'); button.textContent = 'JSON source'; button.id = 'json-source'; button.draggable = true;
    button.style.cssText = 'position:fixed;top:0;right:0;z-index:9999';
    button.addEventListener('dragstart', e => e.dataTransfer!.setData('application/json', '{"type":"STRING/WORD","value":"СОЛНЕЧНЫЙ"}'));
    document.body.append(button);
  });
  await page.locator('#json-source').dragTo(workspace);
  await expect(page.getByTestId('selected-word')).toHaveText([/^солнечный$/i]);
  await page.getByRole('button', { name: 'Задание 7', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить пару', exact: true }).click();
  const a = page.getByRole('region', { name: 'Прилагательное 1', exact: true });
  const n = page.getByRole('region', { name: 'Существительное 1', exact: true });
  await article.getByRole('button', { name: 'Слово:', exact: false }).first().dragTo(a.getByRole('region', { name: 'Рабочая область' }));
  const selected = a.getByTestId('selected-word'); const value = await selected.textContent();
  await selected.getByRole('button').dragTo(n.getByRole('region', { name: 'Рабочая область' }));
  await expect(n.getByTestId('selected-word')).toHaveText(value!);
});

test('retry follows the current training and returning to a landing clears the test', async ({ page }) => {
  let fail = true;
  await page.route('**/api/tests/fog', async route => {
    if (fail) await route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' });
    else await route.continue();
  });
  await page.goto(first.replace(/1$/, '2'));
  await expect(page.getByRole('alert')).toContainText('Тест пока недоступен');
  fail = false; await page.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(page.getByRole('combobox', { name: 'Программа', exact: true })).toHaveValue('fog');
  await expect(page.locator('.letter-word').first()).toHaveAttribute('aria-label', 'туман');
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Доступные тренировки' }).getByRole('link').first().click();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Попробуйте тесты для ВПР' })).toBeVisible();
  await expect(page.getByTestId('test-layout')).toHaveCount(0);
});

test('real touch drag overlay follows finger, drops a non-answer context word and cleans up', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 850, height: 390 }, hasTouch: true, isMobile: true });
  const page = await context.newPage(); await page.goto(first.replace(/1$/, '2'));
  await page.getByRole('button', { name: 'Задание 5', exact: true }).click();
  const source = page.getByRole('article').getByRole('button', { name: 'Слово:', exact: false }).first();
  const value = await source.textContent(), a = await source.boundingBox();
  const target = await page.getByRole('region', { name: 'Рабочая область' }).boundingBox();
  const session = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const x = a!.x + a!.width / 2, y = a!.y + a!.height / 2;
  await touch('touchStart', x, y); await touch('touchMove', x + 25, y);
  await expect(page.getByTestId('drag-overlay')).toHaveText(value!);
  const tx = target!.x + target!.width / 2, ty = target!.y + 20;
  await touch('touchMove', tx, ty);
  expect(Math.abs((await page.getByTestId('drag-overlay').boundingBox())!.x - (tx + 14))).toBeLessThan(.1);
  await touch('touchEnd'); await expect(page.getByTestId('selected-word')).toHaveText(value!);
  await expect(page.getByTestId('drag-overlay')).toHaveCount(0);
  await context.close();
});

test('mobile fullscreen uses a button, native exit is respected, portrait exits without lost work', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, hasTouch: true, isMobile: true });
  const page = await context.newPage(); await page.goto(first);
  await expect(page.getByText('Для удобства поверните устройство горизонтально')).toBeVisible();
  await page.locator('.letter-word').first().getByRole('button').nth(1).tap();
  await page.setViewportSize({ width: 850, height: 390 });
  await expect(page.getByText('Для удобства поверните устройство горизонтально')).toHaveCount(0);
  const enter = page.locator('.site-header').getByRole('button', { name: 'На весь экран', exact: true });
  await expect(enter).toBeVisible(); expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.locator('.mobile-display')).toHaveCount(0);
  await enter.click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(page.getByRole('button', { name: 'Выйти из полноэкранного режима', exact: true })).toHaveCount(0);
  await expect(enter).toHaveCount(0);
  await page.evaluate(() => document.exitFullscreen());
  await expect(enter).toBeVisible(); expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await enter.click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 850, deviceScaleFactor: 1, mobile: true,
    screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.getByText('Для удобства поверните устройство горизонтально')).toBeVisible();
  await expect(page.locator('.letter-word').first().locator('[aria-pressed="true"]')).toHaveCount(1);
  await context.close();
});

test('denied fullscreen and unsupported APIs preserve ordinary mobile page; desktop has no rotation hint', async ({ browser, page }) => {
  await page.goto(first); await expect(page.locator('.mobile-display')).toHaveCount(0);
  await expect(page.locator('.site-header').getByRole('button', { name: 'На весь экран', exact: true })).toBeVisible();
  const context = await browser.newContext({ viewport: { width: 850, height: 390 }, hasTouch: true, isMobile: true });
  const mobile = await context.newPage();
  await mobile.addInitScript(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('Denied')); });
  await mobile.goto(first); await mobile.getByRole('button', { name: 'На весь экран', exact: true }).click();
  await expect(mobile.getByText('Полноэкранный режим недоступен. Можно продолжить в обычном режиме.')).toBeVisible();
  await expect(mobile.locator('.letter-word').first()).toBeVisible();
  await mobile.addInitScript(() => { Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true }); });
  await mobile.reload();
  await expect(mobile.getByText('Полноэкранный режим недоступен в этом браузере.')).toBeVisible();
  await expect(mobile.locator('.letter-word').first()).toBeVisible();
  await context.close();
});

test('desktop fullscreen entry and exit stay in the header; portrait resizing does not force exit', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto(first);
  const header = page.locator('.site-header');
  const enter = header.getByRole('button', { name: 'На весь экран', exact: true });
  const exit = header.getByRole('button', { name: 'Выйти из полноэкранного режима', exact: true });
  await expect(enter).toBeVisible(); await expect(page.locator('.mobile-display')).toHaveCount(0);
  await page.locator('.letter-word').first().getByRole('button').nth(1).click();
  await enter.click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(exit).toBeVisible(); await expect(enter).toHaveCount(0);
  const titleBox = await header.getByRole('heading', { name: 'Готовимся к ВПР' }).boundingBox();
  const exitBox = await exit.boundingBox();
  expect(Math.abs(titleBox!.y + titleBox!.height / 2 - exitBox!.y - exitBox!.height / 2)).toBeLessThan(2);
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 600, height: 900, deviceScaleFactor: 1, mobile: false,
    screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  await expect(exit).toBeVisible(); expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await exit.click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(enter).toBeVisible();
  await expect(page.locator('.letter-word').first().locator('[aria-pressed="true"]')).toHaveCount(1);
  await enter.click(); await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await expect(enter).toBeVisible(); expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
});
