import { esc, share, shortMonth } from './format.js';
import { CARD, H2, H3, LEAD } from './tokens.js';
import { barList, lineChart } from './widgets.js';

const MAX_CARS = 10;

const EDGE = 'border-b border-line';
const NUM = `${EDGE} border-l px-1.5 py-1.5 text-right tabular-nums sm:px-2`;
const FIRST = `${EDGE} py-1.5 pr-1.5 text-left sm:pr-2`;
const STUCK_TOP = 'sticky top-0 z-10 bg-card';
const STUCK_BOTTOM = 'sticky bottom-0 z-10 bg-card';

const compactMonth = (m) => `${shortMonth(m.title)}'${m.key.slice(2, 4)}`;

function monthsTable(months) {
  const rows = months
    .map(
      (m) => `<tr>
        <th scope="row" class="${FIRST} font-normal whitespace-nowrap">
          <span class="sm:hidden">${esc(compactMonth(m))}</span><span class="hidden sm:inline">${esc(m.title)}</span>
        </th>
        <td class="${NUM} font-semibold">${m.count}</td>
        <td class="${NUM}">${esc(share(m.count, m.total))}</td>
        <td class="${NUM}">${m.booked}</td>
      </tr>`
    )
    .join('');

  const count = months.reduce((n, m) => n + m.count, 0);
  const calls = months.reduce((n, m) => n + m.total, 0);
  const booked = months.reduce((n, m) => n + m.booked, 0);
  const foot = `${STUCK_BOTTOM} border-t border-line`;

  return `<div class="max-h-[22rem] overflow-auto lg:max-h-none lg:min-h-0 lg:flex-initial" data-scroll-end>
      <table class="w-full border-separate border-spacing-0 text-xs sm:text-sm">
        <thead>
          <tr class="font-bold">
            <th class="${FIRST} ${STUCK_TOP}">Місяць</th>
            <th class="${NUM} ${STUCK_TOP}">Звернень</th>
            <th class="${NUM} ${STUCK_TOP}">Частка</th>
            <th class="${NUM} ${STUCK_TOP}">Записались</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr class="font-bold">
            <th scope="row" class="py-1.5 pr-1.5 text-left sm:pr-2 ${foot}">Разом</th>
            <td class="border-l px-1.5 py-1.5 text-right tabular-nums sm:px-2 ${foot}">${count}</td>
            <td class="border-l px-1.5 py-1.5 text-right tabular-nums sm:px-2 ${foot}">${esc(share(count, calls))}</td>
            <td class="border-l px-1.5 py-1.5 text-right tabular-nums sm:px-2 ${foot}">${booked}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <p class="mt-2 shrink-0 text-xs text-muted">Частка — від усіх розмов місяця.</p>`;
}

function examplesBlock(examples) {
  if (!examples.length) return '';
  const items = examples
    .map(
      (e) => `<li class="border-line border-t py-2 first:border-t-0">
        <div class="text-xs text-muted">${esc(e.at)} · ${esc(e.manager)} · ${esc(e.service)}${e.car ? ` · ${esc(e.car)}` : ''}</div>
        <div class="text-sm">«${esc(e.quote)}»</div>
      </li>`
    )
    .join('');
  return `<details class="mt-4"><summary class="cursor-pointer text-sm text-muted">Переглянути приклади звернень</summary>
      <ul class="mt-2 list-none p-0">${items}</ul>
    </details>`;
}

function engineSection(report) {
  const engine = report.engine;
  if (!engine?.total) return '';

  const maxMonth = Math.ceil(Math.max(1, ...engine.months.map((m) => m.count)) / 4) * 4;
  const series = [{ byMonth: Object.fromEntries(engine.months.map((m) => [m.key, { count: m.count }])) }];
  const maxService = Math.max(1, ...engine.services.map((s) => s.count));
  const cars = engine.cars.slice(0, MAX_CARS);
  const maxCar = Math.max(1, ...cars.map((c) => c.count));

  return `<section class="${CARD}">
    <h2 class="${H2}">Звернення по двигуну</h2>
    <p class="${LEAD}">Скільки клієнтів телефонували саме по мотору, яка робота їм була потрібна і про які авто йшлося. Рахується по всіх розмовах, а не лише по тих, що визнані угодами: запит про ремонт двигуна важливий навіть тоді, коли клієнт просто дізнавався ціну. Усього знайдено ${engine.total} звернен${engine.total === 1 ? 'ня' : 'ь'}, із них ${engine.repairTotal} — саме ремонтні роботи, решта — планове обслуговування.</p>

    <div class="grid gap-x-4 lg:grid-cols-2">
      <div class="w-full max-w-xl lg:max-w-none">
        ${lineChart(series, engine.months, 'count', { max: maxMonth, title: 'Звернень по двигуну за місяць' })}
      </div>
      <div class="relative min-w-0">
        <div class="lg:absolute lg:inset-0 lg:flex lg:flex-col">
          <h3 class="${H3} shrink-0 lg:mt-0">По місяцях</h3>
          ${monthsTable(engine.months)}
        </div>
      </div>
    </div>

    <h3 class="${H3}">Яка робота потрібна</h3>
    <ul class="list-none p-0">${barList(engine.services.map((s) => ({ label: s.label, count: s.count })), { max: maxService })}</ul>

    ${cars.length ? `<h3 class="${H3}">Які авто</h3>
    <ul class="list-none p-0">${barList(cars.map((c) => ({ label: c.car, count: c.count })), { max: maxCar })}</ul>` : ''}

    ${examplesBlock(engine.examples)}
  </section>`;
}

export { engineSection };
