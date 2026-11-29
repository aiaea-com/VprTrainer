import { test, expect } from '@playwright/test';

for (const width of [390, 768, 1440]) {
  test(`horizontal weighted areas and flat Russian shell at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/?test=rainbow');
    await expect(page.getByRole('heading', { name: 'Готовимся к ВПР' })).toBeVisible();
    await expect(page.getByTestId('test-layout').locator(':scope > *')).toHaveCount(1);
    await page.getByRole('button', { name: 'Задание 3', exact: true }).click();
    const two = await page.getByTestId('test-layout').locator(':scope > *').evaluateAll(areas => areas.map(a => a.getBoundingClientRect().width));
    expect(Math.abs(two[0] - two[1])).toBeLessThan(2);
    await page.getByRole('button', { name: 'Задание 5', exact: true }).click();
    const three = await page.getByTestId('test-layout').locator(':scope > *').evaluateAll(areas => areas.map(a => {
      const b = a.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, right: b.right, radius: getComputedStyle(a).borderRadius };
    }));
    expect(three).toHaveLength(3);
    expect(three[0].x).toBe(0); expect(three[1].x).toBeCloseTo(three[0].right);
    expect(three[2].right).toBeCloseTo(width);
    expect(Math.abs(three[0].width / three[2].width - 2)).toBeLessThan(.15);
    expect(Math.abs(three[1].width / three[2].width - 2)).toBeLessThan(.15);
    expect(three.every(a => a.y === three[0].y && a.radius === '0px')).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const tools = page.getByRole('complementary', { name: 'Инструменты' });
    await expect(tools.locator('summary')).toHaveCount(0);
    for (const name of ['приставка', 'корень', 'суффикс', 'окончание']) {
      await expect(tools.getByRole('button', { name, exact: true })).toBeVisible();
      await expect(tools.getByRole('button', { name, exact: true }).locator('svg')).toHaveCount(1);
    }
    await page.getByRole('button', { name: 'Слово:', exact: false }).first().click();
    await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
    expect((await page.getByTestId('selected-word').boundingBox())!.height).toBeLessThan(30);
    await expect(page.getByRole('article', { name: 'Контекст задания' }).locator('.safe-markdown p')).toHaveCount(3);
    const scroll = await page.getByTestId('test-layout').evaluate(layout => {
      const [context, work, tools] = [...layout.children] as HTMLElement[];
      const old = [work.scrollTop, tools.scrollTop]; context.scrollTop = 100;
      return { context: context.scrollTop, unchanged: work.scrollTop === old[0] && tools.scrollTop === old[1],
        overflow: [...layout.children].some(a => a.scrollWidth > a.clientWidth) };
    });
    expect(scroll.unchanged).toBe(true); expect(scroll.overflow).toBe(false);
  });
}

test('grade-dependent placeholders and Unicode accents on independent words', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('combobox', { name: 'Предмет', exact: true })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Программа', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Класс', exact: true }).selectOption('4');
  await page.getByRole('combobox', { name: 'Предмет', exact: true }).selectOption('ru');
  await expect(page.getByRole('combobox', { name: 'Программа', exact: true })).toBeEnabled();
  await expect(page.getByTestId('test-layout')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Программа', exact: true }).selectOption('rainbow');
  const words = page.locator('.letter-word');
  const letters = words.first().getByRole('button');
  await letters.nth(0).click(); await expect(letters.nth(0)).toContainText('\u0301');
  await letters.nth(1).focus(); await page.keyboard.press('Enter');
  await expect(letters.nth(0)).not.toContainText('\u0301'); await expect(letters.nth(1)).toContainText('\u0301');
  await words.nth(1).getByRole('button').first().click();
  await expect(letters.nth(1)).toContainText('\u0301');
  expect(await words.first().evaluate(e => getComputedStyle(e).userSelect)).toBe('none');
});

test('letter endpoints and horizontal mouse range apply the selected morpheme tool', async ({ page }) => {
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Задание 5', exact: true }).click();
  const word = page.getByRole('button', { name: 'Слово:', exact: false }).first();
  await word.click(); await page.getByRole('button', { name: 'Поместить слово', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Контекст задания' }).locator('.safe-markdown p')).toHaveCount(3);
  await page.getByRole('button', { name: 'суффикс', exact: true }).click();
  const letters = page.locator('.annotated-word .letter');
  await letters.nth(1).click(); await letters.nth(2).click();
  await expect(page.locator('.morpheme-mark.suffix')).toHaveCount(1);
  await page.getByRole('button', { name: 'корень', exact: true }).click();
  const a = await letters.first().boundingBox(), b = await letters.nth(2).boundingBox();
  await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2); await page.mouse.down();
  await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 8 }); await page.mouse.up();
  await expect(page.locator('.morpheme-mark.root')).toHaveCount(1);
});

test('touch vertical scroll remains native and horizontal word drag places from source', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto('/?test=demo');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  const word = page.getByRole('button', { name: 'Слово: Тёплый', exact: true });
  expect(await word.evaluate(e => getComputedStyle(e).touchAction)).toBe('pan-y');
  const from = await word.boundingBox(), to = await page.getByRole('region', { name: 'Рабочая область' }).boundingBox();
  const session = await context.newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  });
  const x = from!.x + from!.width / 2, y = from!.y + from!.height / 2;
  await touch('touchStart', x, y); await touch('touchMove', x + 25, y);
  await touch('touchMove', to!.x + to!.width / 2, to!.y + 30); await touch('touchEnd');
  await expect(page.getByTestId('selected-word')).toHaveText(['Тёплый']);
  await context.close();
});
