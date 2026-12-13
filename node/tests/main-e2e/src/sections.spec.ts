import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SectionTest } from '@vprtrainer/task-contracts';

const ids = ['rainbow', 'fog', 'snow', 'wind', 'ice', 'rain', 'road', 'gas'];
const root = fileURLToPath(new URL('../../../../data/questions/', import.meta.url));
function definition(id: string, number: number) {
  return JSON.parse(readFileSync(`${root}${id}.q${number}.ConfigJson.json`, 'utf8'));
}
function expectedValues(task: ReturnType<typeof definition>) {
  return task.sections.flatMap((section: any, index: number) => {
    if (typeof section === 'string' || section.type === 'ru-word' && section.parts) return [];
    if (section.type === 'multipart') {
      const branch = section.validation[0];
      return section.parts.map((part: any) => ({
        path: [index, part.key, 'value'],
        value: part.key === 'word' ? branch.when.word : branch.then[part.key],
      }));
    }
    const expected = section.validation;
    return [{ path: [index, section.type === 'ru-word' ? 'accent' : 'value'],
      value: section.type === 'ru-word' ? expected.accent : section.type === 'selection' ? expected.value :
        section.type === 'string-collection' ? expected.join('; ') : section.type === 'text-input' ? expected.value[0] : expected[0] }];
  });
}
for (const id of ids) {
  test(`real backend ${id}: all twelve tasks score full credit without public answer rules`, async ({ request }) => {
    const get = await request.get(`http://127.0.0.1:5080/api/tests/${id}`);
    const item = await get.json() as SectionTest;
    expect(item.schemaVersion).toBe(2); expect(item.tasks).toHaveLength(12);
    expect(JSON.stringify(item)).not.toMatch(/"(validation|scoring|awards|when|then)"/);
    const body = {
      schemaVersion: 2, definitionRevision: item.definitionRevision, requestId: `perfect-${id}`,
      answers: item.tasks.map(t => ({ taskId: t.id, values: expectedValues(definition(id, t.number)) })),
    };
    const response = await request.post(`http://127.0.0.1:5080/api/tests/${id}/evaluate`, { data: body });
    expect(response.status()).toBe(200);
    const result = await response.json();
    expect(result.earned).toBe('12'); expect(result.maximum).toBe('12'); expect(result.mark).toBe(5);
    expect(result.tasks.every((t: any) => t.checks.every((c: any) => c.earned === '1'))).toBe(true);
  });
}

test('wrong but present answers turn navigation gray without any correctness checks; visit finish is inert', async ({ page }) => {
  const evaluations: string[] = [];
  page.on('request', request => { if (request.url().endsWith('/evaluate')) evaluations.push(request.url()); });
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  await page.getByRole('textbox', { name: 'Слово', exact: true }).fill('неверно');
  await expect(page.getByRole('button', { name: 'Задание 2', exact: true })).toHaveClass('task-answered');
  await expect(page.locator('.teacher-mark')).toHaveCount(0);
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Завершить работу', exact: true })).toBeVisible();
  expect(evaluations).toHaveLength(0);
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Слово', exact: true })).toHaveValue('неверно');
});

test('under sixty seconds remaining direct finish sends a snapshot and freezes every editor', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  await page.getByRole('textbox', { name: 'Слово', exact: true }).fill('День');
  await page.clock.fastForward(2641000);
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Результаты работы', exact: true })).toBeVisible();
  await expect(page.getByText('Баллы: 1 из 12. Оценка: 1.', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Задания' }).getByRole('button', { name: 'Задание 2', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Слово', exact: true })).toHaveAttribute('readonly', '');
  await expect(page.getByLabel('Результат ответа')).toContainText('+');
  await page.getByRole('navigation', { name: 'Задания' }).getByRole('button', { name: 'Задание 1', exact: true }).click();
  await expect(page.locator('.letter-word button').first()).toBeDisabled();
  await page.getByRole('navigation', { name: 'Задания' }).getByRole('button', { name: 'Задание 3', exact: true }).click();
  await expect(page.locator('.section-answer select').first()).toBeDisabled();
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test('exactly sixty seconds remaining requires confirmation; overdue never auto-finishes', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).testTime = 0;
    Object.defineProperty(performance, 'now', { value: () => (window as any).testTime });
  });
  await page.goto('/?test=rainbow');
  await expect(page.getByRole('timer')).toBeVisible();
  await page.evaluate(() => { (window as any).testTime = 2640000; });
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Подтверждение завершения' })).toBeVisible();
  await page.getByRole('button', { name: 'Нет, я ещё подумаю', exact: true }).click();
  await page.evaluate(() => { (window as any).testTime = 2700001; });
  await expect(page.getByRole('timer')).toContainText('Время вышло');
  await expect(page.getByRole('heading', { name: 'Результаты работы', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Результаты работы', exact: true })).toBeVisible();
});

test('failed finish keeps immutable work and explicit retry sends exactly the same snapshot', async ({ page }) => {
  const snapshots: string[] = [];
  await page.route('**/api/tests/rainbow/evaluate', async route => {
    snapshots.push(route.request().postData()!);
    if (snapshots.length === 1) await route.abort(); else await route.continue();
  });
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  await page.getByRole('textbox', { name: 'Слово', exact: true }).fill('День');
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await page.getByRole('button', { name: 'Да, завершить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Повторить проверку', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Слово', exact: true })).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Повторить проверку', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Результаты работы', exact: true })).toBeVisible();
  expect(snapshots).toHaveLength(2); expect(snapshots[0]).toBe(snapshots[1]);
});

for (const width of [390, 768, 1440]) {
  test(`section layout at ${width}px keeps independent proportional areas and Russian pupil typography`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/?test=rainbow');
    await page.getByRole('button', { name: 'Задание 9', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Существительные', exact: true })).toBeVisible();
    const areas = await page.getByTestId('test-layout').locator(':scope > *').evaluateAll(elements =>
      elements.map(e => ({ width: e.getBoundingClientRect().width, overflow: e.scrollWidth > e.clientWidth })));
    expect(areas).toHaveLength(2); expect(Math.abs(areas[0].width - areas[1].width)).toBeLessThan(2);
    expect(areas.some(a => a.overflow)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const style = await page.getByRole('textbox', { name: 'Существительные', exact: true }).evaluate(e => ({
      color: getComputedStyle(e).color, fontStyle: getComputedStyle(e).fontStyle,
    }));
    expect(style).toEqual({ color: 'rgb(18, 59, 115)', fontStyle: 'italic' });
  });
}

test('pupil completes all twelve actual editors and receives the real backend report with teacher ink and result surfaces', async ({ page }) => {
  await page.goto('/?test=rainbow');
  for (let number = 1; number <= 12; number++) {
    const task = definition('rainbow', number);
    await page.getByRole('navigation', { name: 'Задания' }).getByRole('button', { name: `Задание ${number}`, exact: true }).click();
    for (const answer of expectedValues(task)) {
      const field = page.getByTestId(`answer-${JSON.stringify(answer.path)}`);
      if (answer.path.at(-1) === 'accent') {
        const word = task.sections[answer.path[0]].text;
        await field.getByRole('button', { name: `Ударение: ${word}, буква ${answer.value}`, exact: true }).click();
      } else if (await field.getByRole('combobox').count()) await field.getByRole('combobox').selectOption(answer.value);
      else await field.getByRole('textbox').fill(answer.value);
    }
    await expect(page.getByRole('button', { name: `Задание ${number}`, exact: true })).toHaveClass('task-answered');
    await expect(page.locator('.teacher-mark')).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await page.getByRole('button', { name: 'Да, завершить', exact: true }).click();
  await expect(page.getByText('Баллы: 12 из 12. Оценка: 5.', { exact: true })).toBeVisible();
  await expect(page.locator('.assessment-summary > li')).toHaveCount(12);
  await page.getByRole('navigation', { name: 'Задания' }).getByRole('button', { name: 'Задание 3', exact: true }).click();
  const select = page.locator('.section-answer select').first();
  await expect(select).toBeDisabled();
  expect(await select.evaluate(e => ({ color: getComputedStyle(e).color, style: getComputedStyle(e).fontStyle })))
    .toEqual({ color: 'rgb(18, 59, 115)', style: 'italic' });
  expect(await select.locator('option').last().evaluate(e => getComputedStyle(e).fontStyle)).toBe('italic');
  expect(await page.getByLabel('Результат ответа').evaluate(e => ({ color: getComputedStyle(e).color, style: getComputedStyle(e).fontStyle })))
    .toEqual({ color: 'rgb(139, 26, 26)', style: 'italic' });
  expect(await page.getByTestId('answer-[1,"value"]').evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(183, 228, 199)');
});

test('every allowed noun/adjective analysis branch in all eight variants is actually applicable', async ({ request }) => {
  for (const id of ids) {
    const item = await (await request.get(`http://127.0.0.1:5080/api/tests/${id}`)).json();
    for (const number of [9, 10]) {
      const task = definition(id, number);
      const section = task.sections[3];
      for (const branch of section.validation) {
        const values = expectedValues(task).map((answer: any) => answer.path.length !== 3 ? answer : {
          path: answer.path, value: answer.path[1] === 'word' ? branch.when.word : branch.then[answer.path[1]],
        });
        const response = await request.post(`http://127.0.0.1:5080/api/tests/${id}/evaluate`, { data: {
          schemaVersion: 2, definitionRevision: item.definitionRevision, requestId: 'branch-check',
          answers: [{ taskId: task.id, values }],
        } });
        expect(response.status()).toBe(200);
        const result = await response.json();
        expect(result.tasks[number - 1].earned).toBe('1');
        expect(result.tasks[number - 1].checks.every((c: any) => c.earned === '1')).toBe(true);
      }
    }
  }
});

test('switching variants invalidates an in-flight finish; late results cannot freeze the new work', async ({ page }) => {
  let release: (() => void) | undefined;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/tests/rainbow/evaluate', async route => { await hold; await route.continue().catch(() => {}); });
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await page.getByRole('button', { name: 'Да, завершить', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Проверяем ответы');
  await page.getByRole('combobox', { name: 'Программа', exact: true }).selectOption('road');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  release!();
  await page.getByRole('textbox', { name: 'Слово', exact: true }).fill('Новая работа');
  await expect(page.getByRole('textbox', { name: 'Слово', exact: true })).not.toHaveAttribute('readonly', '');
  await expect(page.getByRole('heading', { name: 'Результаты работы', exact: true })).toHaveCount(0);
});

test('mobile screen direction survives a keyboard-shaped viewport and reflows only on actual rotation', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 850 }, screen: { width: 390, height: 850 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Задание 9', exact: true }).click();
  await page.getByRole('textbox', { name: 'Существительные', exact: true }).fill('Работа');
  await expect(page.locator('html')).toHaveAttribute('data-area-direction', 'vertical');
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 200, screenWidth: 390, screenHeight: 850,
    deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'portraitPrimary', angle: 0 } });
  await expect(page.locator('html')).toHaveAttribute('data-area-direction', 'vertical');
  await expect(page.getByText('Для удобства поверните устройство горизонтально')).toHaveCount(0);
  await session.send('Emulation.setDeviceMetricsOverride', { width: 850, height: 390, screenWidth: 850, screenHeight: 390,
    deviceScaleFactor: 1, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await expect(page.locator('html')).toHaveAttribute('data-area-direction', 'horizontal');
  await expect(page.getByRole('textbox', { name: 'Существительные', exact: true })).toHaveValue('Работа');
  await context.close();
});

test('duplicate collection shows light-green answer, yellow task, red missing task and preserved raw blue work', async ({ page }) => {
  await page.goto('/?test=rainbow');
  await page.getByRole('button', { name: 'Задание 9', exact: true }).click();
  const task = definition('rainbow', 9);
  let raw = '';
  for (const answer of expectedValues(task)) {
    const field = page.getByTestId(`answer-${JSON.stringify(answer.path)}`);
    if (answer.path.length === 2) {
      raw = `${answer.value}; ${task.sections[1].validation[0]}`;
      await field.getByRole('textbox').fill(raw);
    } else if (await field.getByRole('combobox').count()) await field.getByRole('combobox').selectOption(answer.value);
    else await field.getByRole('textbox').fill(answer.value);
  }
  await page.getByRole('button', { name: 'Завершение', exact: true }).click();
  await page.getByRole('button', { name: 'Завершить работу', exact: true }).click();
  await page.getByRole('button', { name: 'Да, завершить', exact: true }).click();
  await expect(page.getByText('Баллы: 0.9 из 12. Оценка: 1.', { exact: true })).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Задания' });
  await expect(navigation.getByRole('button', { name: 'Задание 9', exact: true })).toHaveClass('assessment-partial');
  await expect(navigation.getByRole('button', { name: 'Задание 10', exact: true })).toHaveClass('assessment-incorrect');
  await navigation.getByRole('button', { name: 'Задание 9', exact: true }).click();
  const collection = page.getByTestId('answer-[1,"value"]');
  await expect(collection).toHaveClass('section-answer assessment-attention');
  await expect(collection.getByRole('textbox')).toHaveValue(raw);
  await expect(collection).toContainText('снято 0,1 балла');
  expect(await collection.evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(229, 244, 217)');
  await expect(page.getByTestId('answer-[3,"word","value"]')).toHaveClass('section-answer assessment-correct');
  const before = await collection.getByRole('textbox').inputValue();
  await collection.getByRole('textbox').evaluate(e => e.dispatchEvent(new CustomEvent('vpr-word-drop', {
    detail: JSON.stringify({ type: 'string/word', value: 'Чужое' }),
  })));
  await expect(collection.getByRole('textbox')).toHaveValue(before);
});

test('UAT: uniform upright accent letters, no highlights, blank selections and control-only white surfaces', async ({ page }) => {
  await page.goto('/?test=road');
  const letters = page.locator('.letter-word').first();
  await letters.getByRole('button').first().click();
  const styles = await letters.locator('.letter').evaluateAll(nodes => nodes.map(e => {
    const s = getComputedStyle(e);
    return { color: s.color, style: s.fontStyle, background: s.backgroundColor };
  }));
  expect(new Set(styles.map(s => JSON.stringify(s))).size).toBe(1);
  expect(styles[0]).toEqual({ color: 'rgb(32, 33, 36)', style: 'normal', background: 'rgba(0, 0, 0, 0)' });
  await page.getByRole('button', { name: 'Задание 5', exact: true }).click();
  const field = page.locator('.section-answer').first(), select = field.getByRole('combobox');
  await expect(select).toHaveValue('');
  await expect(select.locator('option').first()).toHaveText('');
  expect(await field.evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(247, 247, 247)');
  expect(await select.evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(255, 255, 255)');
  await expect(select).toHaveAccessibleName('Вопрос');
});

test('UAT: string answers are typed only, without duplicate words or pick/paste/drop transfer', async ({ page }) => {
  await page.goto('/?test=road');
  await page.getByRole('button', { name: 'Задание 2', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Слово', exact: true });
  await input.pressSequentially('день');
  await expect(input).toHaveValue('день');
  const section = page.getByRole('region', { name: 'Задание и работа' });
  await expect(section.locator('.safe-markdown')).toHaveCount(2);
  await expect(section.locator('.safe-markdown').nth(1)).toHaveText('День был тёплым и ясным.');
  await expect(page.locator('.word-token, [data-testid="selected-word"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Поместить слово' })).toHaveCount(0);
  for (const kind of ['paste', 'drop']) {
    const prevented = await input.evaluate((e, kind) => {
      const event = new Event(kind, { bubbles: true, cancelable: true });
      e.dispatchEvent(event); return event.defaultPrevented;
    }, kind);
    expect(prevented).toBe(true);
  }
  await expect(input).toHaveValue('день');
});

for (const width of [400, 1440]) {
  test(`UAT: contiguous diagram, widened root and no decorative answer rulers at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 827 });
    await page.goto('/?test=road');
    await page.getByRole('button', { name: 'Задание 8', exact: true }).click();
    const boxes = await page.locator('.parts-diagram svg').evaluateAll(nodes => nodes.map(e => {
      const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width };
    }));
    expect(boxes).toHaveLength(3);
    expect(boxes[0].width).toBeCloseTo(65.6, 0);
    expect(boxes[1].left).toBeCloseTo(boxes[0].right, 1);
    expect(boxes[2].left).toBeCloseTo(boxes[1].right, 1);
    for (const number of [8, 9, 10]) {
      await page.getByRole('button', { name: `Задание ${number}`, exact: true }).click();
      await expect(page.locator('.section-training hr, .section-training .drop-workspace')).toHaveCount(0);
      const borders = await page.locator('.section-training fieldset').evaluateAll(nodes => nodes.map(e => getComputedStyle(e).borderTopWidth));
      expect(borders.every(b => b === '0px')).toBe(true);
    }
  });
}

for (const mobile of [false, true]) {
  test(`UAT: independent context and question scroll, including changed context (${mobile ? 'mobile' : 'desktop'})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: mobile ? { width: 400, height: 827 } : { width: 1000, height: 550 },
      screen: mobile ? { width: 400, height: 827 } : { width: 1000, height: 550 }, isMobile: mobile });
    const page = await context.newPage();
    await page.route('**/api/tests/road', async route => {
      const response = await route.fetch(), item = await response.json();
      item.contexts.push({ ...item.contexts[0], id: 'other', title: 'Другой контекст' });
      item.tasks[9].context = 'other';
      await route.fulfill({ response, json: item });
    });
    await page.goto('/?test=road');
    await page.getByRole('button', { name: 'Задание 9', exact: true }).click();
    const reading = page.getByRole('article', { name: 'Контекст задания' }), question = page.getByRole('region', { name: 'Задание и работа' });
    await reading.evaluate(e => { e.scrollTop = 120; });
    await expect.poll(() => reading.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
    const top = await reading.evaluate(e => e.scrollTop);
    await question.evaluate(e => { e.scrollTop = 100; });
    await expect.poll(() => question.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Задание 11', exact: true }).click();
    expect(await reading.evaluate(e => e.scrollTop)).toBe(top);
    expect(await question.evaluate(e => e.scrollTop)).toBe(0);
    await page.getByRole('button', { name: 'Задание 9', exact: true }).click();
    expect(await question.evaluate(e => e.scrollTop)).toBe(0);
    await page.getByRole('button', { name: 'Завершение', exact: true }).click();
    await page.getByRole('button', { name: 'Задание 9', exact: true }).click();
    expect(await reading.evaluate(e => e.scrollTop)).toBe(top);
    await page.getByRole('button', { name: 'Задание 10', exact: true }).click();
    expect(await reading.evaluate(e => e.scrollTop)).toBe(0);
    await context.close();
  });
}

test('UAT: lowercase машина and mixed-case conditional words receive actual backend credit', async ({ request }) => {
  const item = await (await request.get('http://127.0.0.1:5080/api/tests/road')).json();
  const values = expectedValues(definition('road', 9));
  for (const value of values) {
    if (value.path.length === 2) value.value = 'машина, обзор, водитель, пешехода';
    if (value.path[1] === 'word') value.value = 'мАшИнА';
  }
  const response = await request.post('http://127.0.0.1:5080/api/tests/road/evaluate', { data: {
    schemaVersion: 2, definitionRevision: item.definitionRevision, requestId: 'uat-case',
    answers: [{ taskId: 'q9', values }],
  } });
  expect(response.status()).toBe(200);
  const task = (await response.json()).tasks[8];
  expect(task.earned).toBe('1');
  expect(task.checks.every((c: any) => c.earned === '1')).toBe(true);
});
