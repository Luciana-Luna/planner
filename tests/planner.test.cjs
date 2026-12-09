'use strict';

const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const fileURL = pathToFileURL(join(__dirname, '..', 'index.html')).href;
let browser;

before(async () => {
  browser = await chromium.launch({ channel: 'chrome', timeout: 15000 });
});

after(async () => {
  await browser?.close();
});

async function openPlanner(t, options = {}) {
  const context = await browser.newContext({ offline: true, ...options });
  t.after(() => context.close());
  await context.addInitScript(() => {
    const RealDate = Date;
    const now = new RealDate(2026, 0, 1, 10, 0);
    window.Date = class extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : [now]));
      }

      static now() {
        return now.getTime();
      }
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  return { context, page };
}

async function createTask(page, title, time, zone = 'home') {
  await page.locator('#add-task').click();
  await page.getByLabel('Название').fill(title);
  await page.getByLabel('Зона').selectOption(zone);
  await page.getByLabel('Время').fill(time);
  await page.getByRole('button', { name: 'Сохранить' }).click();
}

test('offline navigation and task placement across day and time boundaries', async t => {
  const { page } = await openPlanner(t, { viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(fileURL);
  assert.equal(await page.evaluate(() => !navigator.onLine && location.protocol === 'file:'), true);

  const visibleDays = () => page.locator('.day-header:visible').evaluateAll(cells => cells.map(cell => cell.dataset.date));
  assert.deepEqual(await visibleDays(), [
    '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'
  ]);
  await page.locator('#next-week').click();
  assert.equal((await visibleDays())[0], '2026-01-05');
  await page.locator('#previous-week').click();
  await page.locator('#previous-week').click();
  assert.equal((await visibleDays())[0], '2025-12-22');
  await page.locator('#today').click();

  await createTask(page, 'Последняя дневная', '17:59');
  await createTask(page, 'Вечерняя', '18:00');
  await createTask(page, 'Утренняя', '11:59');
  await createTask(page, 'Первая дневная', '12:00', 'freelance');
  await createTask(page, 'Вторая дневная', '12:00', 'luna');
  const times = block => page.locator(`[data-block="${block}"] [data-date="2026-01-01"] .task-card time`)
    .evaluateAll(elements => elements.map(element => element.dateTime));
  assert.deepEqual(await times('morning'), ['11:59']);
  assert.deepEqual(await times('afternoon'), ['12:00', '12:00', '17:59']);
  assert.deepEqual(await times('evening'), ['18:00']);
  assert.deepEqual(await page.locator('[data-block="afternoon"] .task-card strong').allTextContents(),
    ['Первая дневная', 'Вторая дневная', 'Последняя дневная']);

  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(await page.locator('#day-picker button:visible').count(), 7);
  assert.deepEqual(await visibleDays(), ['2026-01-01']);
  await page.locator('#day-picker [data-date="2025-12-31"]').click();
  assert.deepEqual(await visibleDays(), ['2025-12-31']);
  assert.equal(await page.locator('.task-card:visible').count(), 0);
  await page.locator('#next-week').click();
  assert.deepEqual(await visibleDays(), ['2026-01-07']);
  await page.locator('#today').click();
  assert.deepEqual(await visibleDays(), ['2026-01-01']);
  assert.equal(await page.locator('.task-card:visible').count(), 5);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
});

test('create, edit, move, complete and remove one-off tasks with durable storage', async t => {
  const { context, page } = await openPlanner(t);
  await page.goto(fileURL);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'add-task');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: 'Сохранить' });
  await save.click();
  assert.equal(await page.locator('#form-error').isVisible(), true);
  await page.getByLabel('Название').fill('Визит Луны');
  await page.getByLabel('Зона').selectOption('luna');
  const clinic = page.getByLabel('Запись в клинику');
  await clinic.check();
  await page.getByLabel('Зона').selectOption('home');
  assert.equal(await clinic.isVisible(), false);
  await page.getByLabel('Зона').selectOption('luna');
  assert.equal(await clinic.isChecked(), false);
  await clinic.check();
  const note = '<strong>Адрес клиники</strong>';
  await page.getByLabel('Заметка').fill(note);
  await save.click();
  assert.equal(await page.locator('#form-error').isVisible(), true);
  assert.equal(await page.getByLabel('Заметка').inputValue(), note);
  await page.getByLabel('Время').fill('11:30');
  await page.getByLabel('Дата').fill('');
  await save.click();
  assert.equal(await page.locator('#form-error').isVisible(), true);
  await page.getByLabel('Дата').fill('2026-01-01');
  await save.click();

  await page.reload();
  await page.locator('.task-card').click();
  assert.equal(await page.locator('#detail-note').textContent(), note);
  assert.equal(await page.locator('#detail-note strong').count(), 0);
  await page.locator('#edit-task').click();
  assert.equal(await clinic.isChecked(), true);
  await page.getByLabel('Название').fill('Ветклиника');
  await save.click();
  await page.locator('.task-card').click();
  await page.locator('#move-task').click();
  await page.getByLabel('Дата').fill('2026-01-02');
  await page.getByLabel('Время').fill('18:30');
  await save.click();
  assert.equal(await page.locator('[data-block="evening"] [data-date="2026-01-02"] .task-card').count(), 1);
  assert.equal(await page.locator('[data-date="2026-01-01"] .task-card').count(), 0);
  await page.locator('.task-card').click();
  await page.locator('#complete-task').click();
  assert.equal(await page.locator('#complete-task').isVisible(), false);
  await page.keyboard.press('Escape');

  await createTask(page, 'Убрать после проверки', '20:00');
  const removable = page.getByRole('button', { name: /Убрать после проверки/ });
  await removable.click();
  await page.locator('#remove-task').click();
  await page.locator('#cancel-removal').click();
  await page.locator('#remove-task').click();
  await page.locator('#confirm-removal').click();
  assert.equal(await removable.count(), 0);
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto(fileURL);
  const card = reopened.locator('[data-block="evening"] [data-date="2026-01-02"] .task-card');
  assert.equal(await reopened.locator('.task-card').count(), 1);
  assert.equal(await card.locator('strong').textContent(), 'Ветклиника');
  await card.click();
  assert.equal(await reopened.locator('#complete-task').isVisible(), false);
  assert.equal(await reopened.locator('#detail-note').textContent(), note);
});

test('storage failures are shown without losing the draft or overwriting saved data', async t => {
  const { page } = await openPlanner(t);
  await page.goto(fileURL);
  await page.evaluate(() => {
    Object.defineProperty(Storage.prototype, 'setItem', {
      value: () => { throw new DOMException('Quota exceeded', 'QuotaExceededError'); }
    });
  });
  await createTask(page, 'Сохранить черновик', '19:00');
  assert.equal(await page.locator('#dialog-error').isVisible(), true);
  assert.equal(await page.getByLabel('Название').inputValue(), 'Сохранить черновик');
  assert.equal(await page.locator('.task-card').count(), 0);

  await page.reload();
  const raw = '{"version":99,"unknown":[1,2,3]}';
  await page.evaluate(value => localStorage.setItem('weekly-planner', value), raw);
  await page.reload();
  assert.equal(await page.locator('#storage-warning').isVisible(), true);
  await createTask(page, 'Попытка сохранения', '19:00');
  assert.equal(await page.locator('#dialog-error').isVisible(), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('weekly-planner')), raw);
});
