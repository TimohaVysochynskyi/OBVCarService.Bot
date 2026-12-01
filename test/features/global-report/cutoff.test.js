import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSrc, sliceFunction } from '../../helpers/repo.js';
import { reportCutoff } from '../../../src/features/global-report/globalReportData.js';
import { periodSpan } from '../../../src/features/global-report/html/format.js';

const data = readSrc('features/global-report/globalReportData.js');
const repos = readSrc('features/global-report/repo.js') + readSrc('features/reporting/repo.js');

test('удень межа звіту — київська північ сьогодні, а останній день у звіті — вчора', () => {
  const cut = reportCutoff(new Date('2026-12-01T14:05:00.000Z'));
  assert.equal(cut.until.toISOString(), '2026-11-30T22:00:00.000Z');
  assert.equal(cut.through, '2026-11-30');
});

test('одразу після київської півночі вчорашній день уже повний і входить у звіт', () => {
  assert.equal(reportCutoff(new Date('2026-11-30T22:30:00.000Z')).through, '2026-11-30');
});

test('за хвилину до київської півночі сьогоднішній день у звіт ще не входить', () => {
  assert.equal(reportCutoff(new Date('2026-11-30T21:59:00.000Z')).through, '2026-11-29');
});

test('у день переходу на літній час межа стоїть на київській півночі, а не на UTC', () => {
  const cut = reportCutoff(new Date('2026-03-29T12:00:00.000Z'));
  assert.equal(cut.until.toISOString(), '2026-03-28T22:00:00.000Z');
  assert.equal(cut.through, '2026-03-28');
});

test('у день переходу на зимовий час межа теж київська', () => {
  const cut = reportCutoff(new Date('2026-10-25T12:00:00.000Z'));
  assert.equal(cut.until.toISOString(), '2026-10-24T21:00:00.000Z');
  assert.equal(cut.through, '2026-10-24');
});

test('шапка закінчується саме вчорашньою датою', () => {
  const { lastIncluded } = reportCutoff(new Date('2026-12-01T14:05:00.000Z'));
  assert.equal(periodSpan('2026-06-19T06:10:00.000Z', lastIncluded.toISOString()), '19.06 — 30.11.26');
});

test('дата в шапці київська: дзвінок о 01:30 за Києвом не зсувається на попередній день', () => {
  assert.ok(periodSpan('2026-06-18T22:30:00.000Z', '2026-11-30T21:59:59.999Z').startsWith('19.06'));
});

test('кожен запит звіту, крім списку операторів, отримує межу «до вчора»', () => {
  const block = data.slice(data.indexOf('await Promise.all(['), data.indexOf(']);', data.indexOf('await Promise.all([')));
  const calls = [...block.matchAll(/(get\w+)\(([^)]*)\)/g)].map((m) => [m[1], m[2].trim()]);
  assert.ok(calls.length >= 17, `розібрано лише ${calls.length} запитів`);
  const unbounded = calls.filter(([name, arg]) => name !== 'getOperators' && arg !== 'until').map(([name]) => name);
  assert.deepEqual(unbounded, [], `без межі: ${unbounded.join(', ')}`);
});

test('кожен із цих запитів справді обрізає дзвінки межею в SQL', () => {
  const block = data.slice(data.indexOf('await Promise.all(['), data.indexOf(']);', data.indexOf('await Promise.all([')));
  const names = [...block.matchAll(/(get\w+)\(until\)/g)].map((m) => m[1]);
  const missing = names.filter((name) => !sliceFunction(repos, `async function ${name}(`).includes('startedBefore('));
  assert.deepEqual(missing, [], `межа не дійшла до SQL: ${missing.join(', ')}`);
});

test('висновки менеджера аналізуються до тієї ж межі, що й числа', () => {
  assert.match(data, /managerFindings\(person\.name, start, until,/);
});

test('без межі запит поводиться як раніше — /engines і беклоги її не передають', () => {
  assert.match(readSrc('platform/db/filters.js'), /IS NULL OR start_time </);
});
