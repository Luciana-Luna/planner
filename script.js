'use strict';

const LUNA_FUR = '#1A1A1A';
const LUNA_SPOT = '#FFFFFF';
const LUNA_BOW = '#1B5E4F';

const lunaPortrait = document.getElementById('luna-portrait');
if (lunaPortrait) {
  lunaPortrait.style.setProperty('--luna-fur', LUNA_FUR);
  lunaPortrait.style.setProperty('--luna-spot', LUNA_SPOT);
  lunaPortrait.style.setProperty('--luna-bow', LUNA_BOW);
}

const storageKey = 'weekly-planner';
const storageVersion = 1;
const zones = { freelance: 'Фриланс', home: 'Быт', luna: 'Луна' };
const blocks = [
  ['untimed', 'Без времени'],
  ['morning', 'Утро'],
  ['afternoon', 'День'],
  ['evening', 'Вечер']
];
const shortDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
const longDay = new Intl.DateTimeFormat('ru-RU', { weekday: 'long' });
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit' });
const fullDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const byId = id => document.getElementById(id);
const grid = byId('week-grid');
const picker = byId('day-picker');
const dialog = byId('task-dialog');
const form = byId('task-form');
const field = name => form.elements.namedItem(name);
const pages = [byId('task-details'), form, byId('remove-confirmation')];

let weekStart = monday(new Date());
let selectedDay = weekday(new Date());
let activeTaskId = null;
let editorMode = 'create';
let storageBlocked = false;
let tasks = loadTasks();

function weekday(date) {
  return (date.getDay() + 6) % 7;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  next.setDate(next.getDate() + days);
  return next;
}

function monday(date) {
  return addDays(date, -weekday(date));
}

function localDateKey(date) {
  const parts = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  return parts.map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

function parseDay(key) {
  return new Date(key + 'T12:00:00');
}

function validDate(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const date = parseDay(key);
  return !Number.isNaN(date.getTime()) && localDateKey(date) === key;
}

function validTime(time) {
  return typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function validTask(task) {
  return task && typeof task.id === 'string' && Object.hasOwn(zones, task.zone)
    && typeof task.title === 'string' && Boolean(task.title.trim()) && typeof task.note === 'string'
    && validDate(task.date) && validTime(task.time)
    && typeof task.completed === 'boolean' && typeof task.clinic === 'boolean'
    && (!task.clinic || task.zone === 'luna');
}

function message(element, text) {
  element.textContent = text;
  element.hidden = !text;
}

function loadTasks() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return [];
    const saved = JSON.parse(raw);
    if (saved?.version !== storageVersion || !Array.isArray(saved.tasks) || !saved.tasks.every(validTask)
      || new Set(saved.tasks.map(task => task.id)).size !== saved.tasks.length) {
      throw new Error('Invalid saved data');
    }
    return saved.tasks;
  } catch {
    storageBlocked = true;
    message(byId('storage-warning'), 'Не удалось прочитать сохранённые данные. Изменения недоступны.');
    return [];
  }
}

function store(nextTasks) {
  try {
    if (storageBlocked) throw new Error('Saved data could not be read');
    localStorage.setItem(storageKey, JSON.stringify({ version: storageVersion, tasks: nextTasks }));
  } catch {
    message(byId('dialog-error'), 'Не удалось сохранить изменения в браузере.');
    return false;
  }
  tasks = nextTasks;
  renderWeek();
  return true;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function timeLabel(label, dateTime) {
  const node = element('time', '', label);
  node.dateTime = dateTime;
  return node;
}

function dateCell(cell, date, index, today) {
  cell.dataset.date = localDateKey(date);
  cell.toggleAttribute('data-active', index === selectedDay);
  cell.toggleAttribute('data-today', cell.dataset.date === today);
  return cell;
}

function blockFor(time) {
  if (time < '12:00') return 'morning';
  if (time < '18:00') return 'afternoon';
  return 'evening';
}

function taskCard(task) {
  const button = element('button', 'task-card ' + task.zone);
  button.type = 'button';
  button.dataset.taskId = task.id;
  const meta = element('span', 'task-meta');
  meta.append(timeLabel(task.time, task.time), element('span', '', zones[task.zone]));
  if (task.completed) meta.append(element('span', '', 'Выполнено'));
  button.append(element('strong', '', task.title), meta);
  button.addEventListener('click', () => showDetails(task.id));
  return button;
}

function renderWeek(focusPicker = false) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const today = localDateKey(new Date());
  byId('week-title').textContent = fullDate.formatRange(days[0], days[6]);

  picker.replaceChildren(...days.map((date, index) => {
    const key = localDateKey(date);
    const button = element('button');
    button.type = 'button';
    button.dataset.date = key;
    button.setAttribute('aria-label', longDay.format(date) + ', ' + fullDate.format(date));
    button.setAttribute('aria-pressed', String(index === selectedDay));
    if (key === today) button.setAttribute('aria-current', 'date');
    button.append(element('span', '', shortDay.format(date)), timeLabel(String(date.getDate()), key));
    button.addEventListener('click', () => {
      selectedDay = index;
      renderWeek(true);
    });
    return button;
  }));

  const header = element('div', 'week-row week-header');
  header.setAttribute('role', 'row');
  const corner = element('div');
  corner.setAttribute('role', 'cell');
  header.append(corner, ...days.map((date, index) => {
    const cell = dateCell(element('div', 'day-header', longDay.format(date)), date, index, today);
    cell.setAttribute('role', 'columnheader');
    cell.append(timeLabel(shortDate.format(date), localDateKey(date)));
    return cell;
  }));

  const first = localDateKey(days[0]);
  const last = localDateKey(days[6]);
  const visibleTasks = tasks.filter(task => task.date >= first && task.date <= last)
    .sort((a, b) => a.time.localeCompare(b.time));

  const rows = blocks.map(([block, label]) => {
    const row = element('div', 'week-row');
    row.dataset.block = block;
    row.setAttribute('role', 'row');
    const heading = element('div', 'row-label', label);
    heading.setAttribute('role', 'rowheader');
    row.append(heading, ...days.map((date, index) => {
      const cell = dateCell(element('div', 'week-cell'), date, index, today);
      cell.setAttribute('role', 'cell');
      const matches = visibleTasks.filter(task => task.date === cell.dataset.date && blockFor(task.time) === block);
      cell.append(...matches.map(taskCard));
      return cell;
    }));
    return row;
  });

  grid.replaceChildren(header, ...rows);
  if (focusPicker) picker.children[selectedDay].focus();
}

function changeWeek(days) {
  weekStart = addDays(weekStart, days);
  renderWeek();
}

function showDate(key) {
  const date = parseDay(key);
  weekStart = monday(date);
  selectedDay = weekday(date);
  renderWeek();
}

function activeTask() {
  return tasks.find(task => task.id === activeTaskId);
}

function showPanel(panel, title, focusTarget) {
  byId('dialog-title').textContent = title;
  message(byId('dialog-error'), '');
  for (const page of pages) page.hidden = page !== panel;
  if (!dialog.open) dialog.showModal();
  focusTarget.focus();
}

function showDetails(id) {
  activeTaskId = id;
  const task = activeTask();
  const meta = byId('detail-meta');
  meta.replaceChildren(
    zones[task.zone] + ' · ',
    timeLabel(fullDate.format(parseDay(task.date)) + ', ' + task.time, task.date + 'T' + task.time)
  );
  if (task.clinic) meta.append(' · Запись в клинику');
  if (task.completed) meta.append(' · Выполнено');
  byId('detail-note').textContent = task.note;
  byId('detail-note').hidden = !task.note;
  for (const buttonID of ['complete-task', 'edit-task', 'move-task', 'remove-task']) {
    byId(buttonID).hidden = task.completed;
  }
  showPanel(byId('task-details'), task.title, byId('close-dialog'));
}

function updateClinicOption() {
  const isLuna = field('zone').value === 'luna';
  byId('clinic-option').hidden = !isLuna;
  if (!isLuna) field('clinic').checked = false;
}

function showEditor(mode) {
  editorMode = mode;
  const task = mode === 'create' ? null : activeTask();
  if (!task) activeTaskId = null;
  form.reset();
  field('title').value = task?.title ?? '';
  field('zone').value = task?.zone ?? 'home';
  field('note').value = task?.note ?? '';
  field('clinic').checked = task?.clinic ?? false;
  field('date').value = task?.date ?? localDateKey(addDays(weekStart, selectedDay));
  field('time').value = task?.time ?? '';
  byId('task-basics').hidden = mode === 'move';
  updateClinicOption();
  message(byId('form-error'), '');
  const titles = { create: 'Новая разовая задача', edit: 'Изменить задачу', move: 'Перенести задачу' };
  showPanel(form, titles[mode], mode === 'move' ? field('date') : field('title'));
}

function saveTask(event) {
  event.preventDefault();
  const title = field('title').value.trim();
  const date = field('date').value;
  const time = field('time').value;
  const zone = field('zone').value;
  if (!title) {
    message(byId('form-error'), 'Введите название задачи.');
    field('title').focus();
    return;
  }
  if (!validDate(date) || !validTime(time)) {
    message(byId('form-error'), 'Укажите дату и время задачи.');
    field(validDate(date) ? 'time' : 'date').focus();
    return;
  }
  message(byId('form-error'), '');
  const previous = activeTask();
  const task = {
    id: previous?.id ?? crypto.randomUUID(),
    title,
    zone,
    date,
    time,
    clinic: zone === 'luna' && field('clinic').checked,
    note: field('note').value,
    completed: previous?.completed ?? false
  };
  const nextTasks = previous
    ? tasks.map(item => item.id === previous.id ? task : item)
    : [...tasks, task];
  if (store(nextTasks)) {
    activeTaskId = task.id;
    showDate(task.date);
    dialog.close();
  }
}

byId('previous-week').addEventListener('click', () => changeWeek(-7));
byId('next-week').addEventListener('click', () => changeWeek(7));
byId('today').addEventListener('click', () => showDate(localDateKey(new Date())));
byId('add-task').addEventListener('click', () => showEditor('create'));
byId('close-dialog').addEventListener('click', () => dialog.close());
byId('edit-task').addEventListener('click', () => showEditor('edit'));
byId('move-task').addEventListener('click', () => showEditor('move'));
byId('complete-task').addEventListener('click', () => {
  const nextTasks = tasks.map(task => task.id === activeTaskId ? { ...task, completed: true } : task);
  if (store(nextTasks)) showDetails(activeTaskId);
});
byId('remove-task').addEventListener('click', () => {
  showPanel(byId('remove-confirmation'), 'Убрать задачу?', byId('cancel-removal'));
});
byId('cancel-removal').addEventListener('click', () => showDetails(activeTaskId));
byId('confirm-removal').addEventListener('click', () => {
  if (store(tasks.filter(task => task.id !== activeTaskId))) dialog.close();
});
byId('cancel-edit').addEventListener('click', () => {
  if (activeTaskId) showDetails(activeTaskId);
  else dialog.close();
});
dialog.addEventListener('close', () => {
  const card = [...grid.querySelectorAll('[data-task-id]')].find(node => node.dataset.taskId === activeTaskId);
  (card ?? byId('add-task')).focus();
  activeTaskId = null;
});
field('zone').addEventListener('change', updateClinicOption);
form.addEventListener('submit', saveTask);

renderWeek();
