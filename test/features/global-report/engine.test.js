import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SRC, readRepo, readSrc, orphanClasses } from '../../helpers/repo.js';
import { el, makeDom } from '../../helpers/fakeDom.js';
import { engineSection } from '../../../src/features/global-report/html/engine.js';
import { monthAxisLabels } from '../../../src/features/global-report/html/widgets.js';
import { report } from './fixture.js';

const HTML_DIR = path.join(SRC, 'features/global-report/html');
const css = readSrc('features/global-report/site/app.css');
const appJs = readSrc('features/global-report/site/app.js');

const month = (key, title, count, total, booked) => ({ key, title, count, total, booked });
const real = {
  ...report,
  engine: {
    ...report.engine,
    total: 197,
    months: [
      month('2026-06', 'червень 2026', 14, 257, 3),
      month('2026-07', 'липень 2026', 38, 644, 3),
      month('2026-08', 'серпень 2026', 42, 568, 7),
      month('2026-09', 'вересень 2026', 37, 588, 6),
      month('2026-10', 'жовтень 2026', 36, 571, 5),
      month('2026-11', 'листопад 2026', 30, 385, 1),
    ],
  },
};
const html = engineSection(real);

test('жодна таблиця звіту не має класу grid — у Tailwind це display:grid, і таблиця розсипається', () => {
  const offenders = [];
  for (const file of fs.readdirSync(HTML_DIR).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(HTML_DIR, file), 'utf8');
    for (const m of src.matchAll(/<table class="([^"]*)"/g)) {
      if (m[1].split(/\s+/).includes('grid')) offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test('таблиця «По місяцях» має рамки й відступи комірок, як таблиця категорій', () => {
  const table = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  assert.match(table, /border-separate border-spacing-0/);
  assert.match(table, /border-b border-line border-l px-1\.5 py-1\.5 text-right/);
});

test('таблиця займає весь свій стовпець — праворуч від неї не лишається порожнечі', () => {
  assert.match(html, /<table class="w-full /);
});

test('на десктопі таблиця рівно заввишки з графіком, а довша прокручується всередині', () => {
  assert.match(html, /<div class="relative min-w-0">\s*<div class="lg:absolute lg:inset-0 lg:flex lg:flex-col">/);
  assert.match(html, /<div class="max-h-\[22rem\] overflow-auto lg:max-h-none lg:min-h-0 lg:flex-initial" data-scroll-end>/);
});

test('під час прокрутки шапка й рядок «Разом» лишаються на місці', () => {
  const head = html.slice(html.indexOf('<thead>'), html.indexOf('</thead>'));
  const foot = html.slice(html.indexOf('<tfoot>'), html.indexOf('</tfoot>'));
  assert.equal((head.match(/sticky top-0/g) || []).length, 4);
  assert.equal((foot.match(/sticky bottom-0/g) || []).length, 4);
});

test('у таблиці є підсумковий рядок, і частка в ньому рахується від усіх розмов, а не середнім відсотків', () => {
  const foot = html.slice(html.indexOf('<tfoot>'), html.indexOf('</tfoot>'));
  assert.match(foot, />Разом</);
  assert.match(foot, />197</);
  assert.match(foot, />6\.5%</);
  assert.match(foot, />25</);
});

test('на телефоні місяць коротший (чер\'26), на ширшому екрані — повна назва', () => {
  assert.match(html, /<span class="sm:hidden">чер'26<\/span><span class="hidden sm:inline">червень 2026<\/span>/);
});

test('графік не розтягується на всю картку: поруч із таблицею на десктопі й обмежений на планшеті', () => {
  assert.match(html, /<div class="grid gap-x-4 lg:grid-cols-2">\s*<div class="w-full max-w-xl lg:max-w-none">\s*<figure/);
});

const monthsFrom = (count) => Array.from({ length: count }, (_, i) => {
  const m = 5 + i;
  const year = 2026 + Math.floor(m / 12);
  const names = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
  return { key: `${year}-${String((m % 12) + 1).padStart(2, '0')}`, title: `${names[m % 12]} ${year}` };
});

test('пів року в межах одного року — підписаний кожен місяць, без року', () => {
  assert.deepEqual(monthAxisLabels(monthsFrom(6), 286), ['чер', 'лип', 'сер', 'вер', 'жов', 'лис']);
});

test('коли місяців стає більше, ніж уміщається, підписи проріджуються, а останній місяць підписаний завжди', () => {
  const labels = monthAxisLabels(monthsFrom(20), 286);
  const shown = labels.filter(Boolean);
  assert.ok(shown.length <= 7, `підписів ${shown.length}`);
  assert.equal(labels.at(-1), "січ'28");
});

test('коли дані охоплюють кілька років, у підписі місяця є рік — інакше «чер» двох років не розрізнити', () => {
  assert.ok(monthAxisLabels(monthsFrom(20), 286).filter(Boolean).every((l) => /'\d\d$/.test(l)));
});

test('на густому графіку точки менші, щоб не злипатись у суцільну лінію', () => {
  const dense = engineSection({ ...real, engine: { ...real.engine, months: monthsFrom(20).map((m) => ({ ...m, count: 10, total: 100, booked: 1 })) } });
  assert.ok(/r="2\.5"/.test(dense) && !/r="3\.5"/.test(dense));
  assert.ok(/r="3\.5"/.test(html));
});

test('таблиця відкривається на найсвіжіших місяцях: app.js прокручує її до кінця', () => {
  const box = el('div', { 'data-scroll-end': '' });
  box.scrollHeight = 480;
  const dom = makeDom(el('body', {}, [box]), { data: { managers: {}, series: {}, lines: {}, lineManagers: {} } });
  dom.run(appJs);
  assert.equal(box.scrollTop, 480);
});

test('вісь кількості звернень підписана цілими числами — півзвернення не буває', () => {
  const ticks = [...html.matchAll(/class="chart-axis">([^<]+)</g)].map((m) => m[1]).filter((t) => /^\d/.test(t));
  assert.deepEqual(ticks, ['0', '11', '22', '33', '44']);
});

test('кожен клас секції має правило в зібраному CSS', () => {
  const { orphans } = orphanClasses(html, css, appJs);
  assert.deepEqual(orphans, [], `класи без правила: ${orphans.join(', ')}`);
});

test('на вузькому екрані підписи осей графіків більші — SVG там стискається нижче масштабу 1', () => {
  assert.match(readRepo('tailwind/input.css'), /@media \(max-width: 639px\) \{\s*\.chart-axis \{\s*font-size: 13px;/);
});
