import { test, expect } from '@playwright/test';

const passages = [
  ['rainbow', 'Откуда берётся радуга'], ['fog', 'Как появляется туман'],
  ['snow', 'Первый снег'], ['wind', 'Почему дует ветер'],
  ['ice', 'Безопасность на льду'], ['rain', 'Если начался сильный дождь'],
  ['road', 'Безопасность возле дороги'], ['gas', 'Что делать при запахе газа'],
] as const;

for (const [id, title] of passages) {
  test(`approved ${id}: complete item, article/editor navigation, retained work and reset`, async ({ page }) => {
    await page.goto(`/?test=${id}`);
    await expect(page.getByRole('heading', { name: 'Готовимся к ВПР', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Программа' })).toHaveValue(id);
    await expect(page.getByRole('combobox', { name: 'Программа' }).locator('optgroup option')).toHaveCount(9);
    await expect(page.getByRole('navigation', { name: 'Задания' }).getByRole('button')).toHaveCount(13);
    await expect(page.getByTestId('test-layout')).toHaveClass('test-layout full');
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    await expect(page.getByTestId('test-layout')).toHaveClass('test-layout split');
    await expect(page.getByRole('article', { name: 'Контекст задания' })).toContainText(title);
    await expect(page.getByRole('article', { name: 'Контекст задания' }).locator('.safe-markdown p')).toHaveCount(3);
    await expect(page.getByRole('article', { name: 'Контекст задания' })).not.toContainText('План:');
    await page.locator('.section-answer select').first().selectOption({ index: 1 });
    const chosen = await page.locator('.section-answer select').first().inputValue();
    await page.getByRole('button', { name: 'Задание 4', exact: true }).click();
    await page.locator('.section-answer select').first().selectOption({ index: 1 });
    for (const number of [5, 6, 7, 8, 9, 10, 11, 12]) {
      await page.getByRole('button', { name: `Задание ${number}`, exact: true }).click();
      if ([6, 12].includes(number)) await expect(page.getByRole('article', { name: 'Контекст задания' })).toHaveCount(0);
      else await expect(page.getByRole('article', { name: 'Контекст задания' })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    expect(chosen).toBeTruthy();
    await expect(page.locator('.section-answer select').first()).toHaveValue(chosen);
    await page.reload();
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    await expect(page.locator('.section-answer select').first()).toHaveValue('');
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  });
}

test('landing selects an explicit approved training and changing text starts fresh work', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Готовимся к ВПР', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Класс', exact: true }).selectOption('4');
  await page.getByRole('combobox', { name: 'Предмет', exact: true }).selectOption('ru');
  await page.getByRole('combobox', { name: 'Программа', exact: true }).selectOption('rainbow');
  await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
  await page.locator('.section-answer select').first().selectOption({ index: 1 });
  await page.getByRole('combobox', { name: 'Программа', exact: true }).selectOption('road');
  await expect(page).toHaveURL(/trainings\/7$/);
  await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
  await expect(page.locator('.section-answer select').first()).toHaveValue('');
});
