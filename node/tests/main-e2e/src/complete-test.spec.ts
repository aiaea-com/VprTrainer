import { test, expect } from '@playwright/test';

test('real API, navigation, split/full context, independent work and F5 reset', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.method() + ' ' + request.url()); });
  await page.goto('/?test=demo');
  await expect(page.getByRole('navigation', { name: 'Задания' })).toBeVisible();
  await expect(page.getByTestId('test-layout')).toHaveClass('test-layout full');
  const stress = page.getByRole('button', { name: 'молоко: о, позиция 2', exact: true });
  await stress.click(); await expect(stress).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
  await expect(page.getByTestId('test-layout')).toHaveClass('test-layout split');
  await expect(page.getByRole('article', { name: 'Контекст задания' })).toContainText('маленькая птица');
  await page.getByRole('textbox', { name: 'Моя работа' }).fill('Мой временный ответ');
  await page.getByRole('button', { name: 'Задание 4', exact: true }).click();
  await page.getByRole('textbox', { name: 'Первый пункт' }).fill('Начало');
  await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Моя работа' })).toHaveValue('Мой временный ответ');
  await page.getByRole('button', { name: 'Задание 1', exact: true }).click();
  await expect(stress).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('article', { name: 'Контекст задания' })).toHaveCount(0);
  expect(requests).toHaveLength(1);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  await page.reload();
  await expect(stress).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Моя работа' })).toHaveValue('');
  expect(requests).toHaveLength(2);
});

test('real complete test word selection and morpheme grapheme range tools', async ({ page }) => {
  await page.goto('/?test=demo');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  await page.getByRole('button', { name: 'Слово: Тёплый', exact: true }).dragTo(page.getByRole('region', { name: 'Рабочая область' }));
  await expect(page.getByTestId('selected-word')).toHaveText(['Тёплый']);
  await page.getByRole('button', { name: 'Задание 5', exact: true }).click();
  await page.getByRole('button', { name: 'Слово: Садовник', exact: true }).first().click();
  await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
  await page.getByRole('button', { name: 'корень', exact: true }).click();
  await page.getByRole('button', { name: 'Отметить: корень', exact: true }).click();
  await expect(page.getByText('Корень: Садовник', { exact: false })).toBeVisible();
  await page.getByRole('article').getByRole('button', { name: 'Слово: Садовник', exact: true }).first().click();
  await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
  await expect(page.getByText('Корень: Садовник', { exact: false })).toBeVisible();
  await page.getByLabel('Начало части слова').selectOption('8');
  await page.getByRole('button', { name: 'окончание', exact: true }).click();
  await page.getByRole('button', { name: 'Отметить: окончание', exact: true }).click();
  await expect(page.getByText('Окончание: нулевое', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Слово: деревья', exact: true }).click();
  await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Удалить отметку', exact: false })).toHaveCount(0);
});

test('noun target change clears features and pair slots support independent word drops', async ({ page }) => {
  await page.goto('/?test=demo');
  await page.getByRole('button', { name: 'Задание 6', exact: true }).click();
  for (const word of ['птица', 'сад']) {
    await page.getByRole('button', { name: `Слово: ${word}`, exact: true }).click();
    await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
  }
  await page.getByLabel('Слово для разбора', { exact: true }).selectOption('0');
  await page.getByLabel('Род', { exact: true }).selectOption('feminine');
  await page.getByLabel('Слово для разбора', { exact: true }).selectOption('1');
  await expect(page.getByLabel('Род', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Задание 7', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить пару', exact: true }).click();
  const adjective = page.getByRole('region', { name: 'Прилагательное 1', exact: true });
  const noun = page.getByRole('region', { name: 'Существительное 1', exact: true });
  await adjective.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await page.getByRole('article').getByRole('button', { name: 'Слово: маленькая', exact: true }).dragTo(adjective.getByRole('region', { name: 'Рабочая область' }));
  await expect(adjective.getByTestId('selected-word')).toHaveText(['маленькая']);
  await noun.evaluate(element => element.scrollIntoView({ block: 'start' }));
  await page.getByRole('article').getByRole('button', { name: 'Слово: птица', exact: true }).dragTo(noun.getByRole('region', { name: 'Рабочая область' }));
  await expect(noun.getByTestId('selected-word')).toHaveText(['птица']);
  const pair = page.getByLabel('Пара для разбора', { exact: true });
  await pair.selectOption({ label: 'маленькая — птица' });
  await page.getByLabel('Число', { exact: true }).selectOption('singular');
  await page.getByRole('button', { name: 'Удалить пару 1', exact: true }).click();
  await expect(pair).toHaveValue('');
  await expect(page.getByLabel('Число', { exact: true })).toHaveCount(0);
});

test('load errors require explicit retry and do not become a ready empty test', async ({ page }) => {
  let fail = true;
  await page.route('**/api/tests/demo', async route => {
    if (fail) await route.fulfill({ status: 503, contentType: 'application/problem+json', body: '{}' });
    else await route.continue();
  });
  await page.goto('/?test=demo');
  await expect(page.getByRole('alert')).toContainText('Тест пока недоступен');
  await expect(page.getByRole('navigation', { name: 'Задания' })).toHaveCount(0);
  fail = false; await page.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(page.getByRole('navigation', { name: 'Задания' })).toBeVisible();
});

test('foreign-source configurations reject the whole response', async ({ page }) => {
  await page.route('**/api/tests/demo', async route => {
    const response = await route.fetch(); const item = await response.json();
    item.questions[1].config.sourceIds = ['garden1'];
    await route.fulfill({ response, json: item });
  });
  await page.goto('/?test=demo');
  await expect(page.getByRole('alert')).toContainText('Некорректный формат теста');
  await expect(page.getByRole('navigation', { name: 'Задания' })).toHaveCount(0);
});

for (const fault of ['kind', 'version', 'capability', 'oversize', 'html'] as const) {
  test(`whole-response admission rejects ${fault}`, async ({ page }) => {
    await page.route('**/api/tests/demo', async route => {
      if (fault === 'html') { await route.fulfill({ status: 200, contentType: 'text/html', body: '<html>not a test</html>' }); return; }
      const response = await route.fetch(); const item = await response.json();
      if (fault === 'kind') item.questionTypes[0].interactionKind = 'unregistered';
      if (fault === 'version') item.schemaVersion = 99;
      if (fault === 'capability') item.questionTypes[0].requiredCapabilities.push('pen');
      if (fault === 'oversize') item.questions[0].promptMarkdown = 'я'.repeat(8193);
      await route.fulfill({ response, json: item });
    });
    await page.goto('/?test=demo');
    await expect(page.getByRole('alert')).toContainText('Некорректный формат теста');
    await expect(page.getByRole('navigation', { name: 'Задания' })).toHaveCount(0);
  });
}

test('Markdown renders text but never raw HTML, remote images, SVG or active links', async ({ page }) => {
  const external: string[] = [];
  page.on('request', r => { if (new URL(r.url()).hostname !== '127.0.0.1') external.push(r.url()); });
  await page.route('**/api/tests/demo', async route => {
    const response = await route.fetch(); const item = await response.json();
    item.questions[0].promptMarkdown = '**Важное**\n\n<script>window.pwned=true</script>\n\n![remote](https://example.invalid/image.png)\n\n[link](javascript:alert(1))\n\n![svg](data:image/svg+xml;base64,PHN2Zz4=)';
    await route.fulfill({ response, json: item });
  });
  await page.goto('/?test=demo');
  await expect(page.locator('strong')).toHaveText('Важное');
  await expect(page.locator('.safe-markdown img, .safe-markdown script, .safe-markdown a')).toHaveCount(0);
  expect(await page.evaluate(() => Object.hasOwn(window, 'pwned'))).toBe(false);
  expect(external).toEqual([]);
});
