import { test, expect } from '@playwright/test';

test('native word drag, source preservation, duplicates, keyboard place and F5 reset', async ({ page }) => {
  await page.addInitScript(() => {
    const original = DataTransfer.prototype.setDragImage;
    DataTransfer.prototype.setDragImage = function (image, x, y) {
      (window as unknown as { wordPreview: string | null }).wordPreview = image.textContent;
      original.call(this, image, x, y);
    };
  });
  await page.goto('/?fixture=word-selection');
  const source = page.getByLabel('Текст для выбора слов');
  const before = await source.innerText();
  const word = page.getByRole('button', { name: 'Слово: Лиса', exact: true }).first();
  const workspace = page.getByRole('region', { name: 'Рабочая область' });
  await word.dragTo(workspace);
  expect(await page.evaluate(() => (window as unknown as { wordPreview: string }).wordPreview)).toBe('Лиса');
  await expect(page.getByTestId('selected-word')).toHaveText(['Лиса']);
  await word.dragTo(workspace);
  await expect(page.getByTestId('selected-word')).toHaveCount(1);
  await expect(source).toHaveText(before!);
  await page.getByRole('button', { name: 'Слово: книгу', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
  await expect(page.getByTestId('selected-word')).toHaveText(['Лиса', 'книгу']);
  await page.getByRole('button', { name: 'Поднять книгу' }).click();
  await expect(page.getByTestId('selected-word')).toHaveText(['книгу', 'Лиса']);
  await page.getByRole('button', { name: 'Удалить Лиса', exact: true }).click();
  await expect(page.getByTestId('selected-word')).toHaveText(['книгу']);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length })))
    .toEqual({ local: 0, session: 0 });
  expect(await page.evaluate(() => indexedDB.databases())).toHaveLength(0);
  await page.reload();
  await expect(page.getByTestId('selected-word')).toHaveCount(0);
});

test('single selection replaces; foreign and stale drops cannot change work', async ({ page }) => {
  await page.goto('/?fixture=word-selection');
  await page.getByLabel('Режим выбора').selectOption('single');
  const workspace = page.getByRole('region', { name: 'Рабочая область' });
  await page.getByRole('button', { name: 'Слово: книгу', exact: true }).dragTo(workspace);
  await page.getByRole('button', { name: 'Слово: лист', exact: true }).dragTo(workspace);
  await expect(page.getByTestId('selected-word')).toHaveText(['лист']);
  await workspace.evaluate(element => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/html', '<b>foreign</b>');
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
  });
  await expect(page.getByTestId('selected-word')).toHaveText(['лист']);
  const captured = await page.getByRole('button', { name: 'Слово: книгу', exact: true }).evaluate(element => {
    const dataTransfer = new DataTransfer();
    element.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
    return dataTransfer.getData('application/x-vprtrainer-word+json');
  });
  await page.getByRole('button', { name: 'Начать заново' }).click();
  await workspace.evaluate((element, raw) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('application/x-vprtrainer-word+json', raw);
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
  }, captured);
  await expect(page.getByTestId('selected-word')).toHaveCount(0);
});
