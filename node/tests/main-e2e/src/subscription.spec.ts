import { test, expect } from '@playwright/test';

const trial = ['Откуда берётся радуга', 'Безопасность возле дороги'];
const subscription = ['Как появляется туман', 'Первый снег', 'Почему дует ветер', 'Безопасность на льду',
  'Если начался сильный дождь', 'Что делать при запахе газа', 'И многое другое по подписке...'];
const root = '/workshops/ru-ru/grade4/russian/trainings/';

for (const width of [390, 850, 1440]) {
  test(`exact trial/subscription groups and each subscription choice navigates without loading a test at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(root + '1');
    const program = page.getByRole('combobox', { name: 'Программа', exact: true });
    await expect(program).toHaveValue('rainbow');
    expect(await program.locator('optgroup').evaluateAll(groups => groups.map(group => group.getAttribute('label'))))
      .toEqual(['Пробный тест', 'Больше вариантов по подписке']);
    await expect(program.locator('optgroup[label="Пробный тест"] option')).toHaveText(trial);
    await expect(program.locator('optgroup[label="Больше вариантов по подписке"] option')).toHaveText(subscription);
    await program.selectOption('road'); await expect(page).toHaveURL(new RegExp(root + '7$'));
    await expect(program).toHaveValue('road');
    const requests: string[] = [];
    page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/tests/')) requests.push(r.url()); });
    for (const title of subscription) {
      await program.selectOption({ label: title });
      await expect(page).toHaveURL(/\/account\/subscribe$/);
      await expect(page.getByRole('heading', { name: 'Оформление подписки', exact: true })).toBeVisible();
      await expect(page.getByText('Уже скоро', { exact: true })).toBeVisible();
      await expect(page.getByTestId('test-layout')).toHaveCount(0);
    }
    expect(requests).toEqual([]);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Оформление подписки', exact: true })).toBeVisible();
    await page.goBack(); await expect(page).toHaveURL(new RegExp(root + '7$'));
    await expect(program).toHaveValue('road');
    await page.goForward(); await expect(page).toHaveURL(/\/account\/subscribe$/);
    await program.selectOption('rainbow'); await expect(page).toHaveURL(new RegExp(root + '1$'));
    await expect(program).toHaveValue('rainbow');
  });
}

test('landing keeps all titles visible in two groups with truthful trial/subscribe anchor destinations', async ({ page }) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Доступные тренировки' });
  const groups = navigation.locator('.program-group');
  await expect(groups.locator('h3')).toHaveText(['Пробный тест', 'Больше вариантов по подписке']);
  await expect(groups.nth(0).getByRole('link')).toHaveText(trial);
  await expect(groups.nth(1).getByRole('link')).toHaveText(subscription);
  await expect(groups.nth(0).getByRole('link').nth(0)).toHaveAttribute('href', root + '1');
  await expect(groups.nth(0).getByRole('link').nth(1)).toHaveAttribute('href', root + '7');
  for (const title of subscription) {
    const link = navigation.getByRole('link', { name: title, exact: true });
    await expect(link).toHaveAttribute('href', '/account/subscribe');
    await link.click();
    await expect(page.getByRole('heading', { name: 'Оформление подписки', exact: true })).toBeVisible();
    await page.goBack();
  }
  await page.goto('/account/subscribe');
  await expect(page.getByText('Уже скоро', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
});
