import { InlineKeyboard } from 'grammy';
import { buildGlobalReport, reportCutoff, ALL } from './globalReportData.js';
import { buildSite } from './globalReportBundle.js';
import { getSiteBuiltThrough, markSiteBuiltThrough } from './repo.js';
import { periodSpan } from './html/format.js';
import { withProgress } from '../../platform/telegram/ui.js';
import { alertOnce, alertText } from '../ops/alerts.js';
import { recordError } from '../ops/errorLog.js';
import { describeError } from '../../shared/errors.js';
import { DATA, NOTICES } from '../../shared/errorTexts.js';
import { kyivParts } from '../../shared/time.js';
import { config } from '../../shared/config.js';

const NOTICE = '⏳ Звіт за весь період готується. Перший раз це займає кілька хвилин.';
const OPEN_BUTTON = '📊 Відкрити звіт';
const NIGHTLY_HOUR = config.report.siteRebuildHour;
const NIGHTLY_CHECK_MS = 5 * 60 * 1000;
const NIGHTLY_RETRY_MS = 60 * 60 * 1000;
const NIGHTLY_REMINDER_MIN = 24 * 60;
const ALERT_KEY = 'report_site';

let inFlight = null;
let nextNightlyAttempt = 0;

const settledAt = (date, hour = NIGHTLY_HOUR) => kyivParts(date).hour >= hour;

function nightlyDue(now, builtThrough, hour = NIGHTLY_HOUR) {
  if (builtThrough === reportCutoff(now).through) return false;
  return settledAt(now, hour);
}

async function recordBuild(report, startedAt) {
  const complete = !report.managers.some((m) => m.partial);
  if (!complete || !settledAt(startedAt)) return complete;
  await markSiteBuiltThrough(report.period.through).catch((err) =>
    console.error(`[globalReport] позначка збірки не збереглась: ${err.message}`)
  );
  await alertOnce(ALERT_KEY, { active: false, recovered: () => NOTICES.reportSiteRecovered }).catch(() => {});
  return complete;
}

function rebuildSite(options = {}) {
  if (inFlight) return inFlight;
  const startedAt = new Date();
  inFlight = (async () => {
    const report = await buildGlobalReport({ ...options, now: startedAt });
    const built = await buildSite(report);
    const complete = await recordBuild(report, startedAt);
    return { report, built, complete };
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

function summary(report, built) {
  const t = report.totals;
  const lines = [
    '📊 Звіт за весь період оновлено',
    `Період: ${periodSpan(report.period.start, report.period.end)}`,
    `${t.calls} дзвінків · ${t.hours} год розмов · ${t.managers} менеджери`,
    '',
    `Угоди ${t.purposes.sales} · інформаційні ${t.purposes.info} · службові ${t.purposes.other} · особисті ${t.purposes.personal}`,
    `Відмов СТО: ${report.declines.serviceTotal}`,
  ];

  if (built.audio.files) {
    lines.push(`Аудіо-фрагментів під прикладами: ${built.audio.files}`);
  } else if (built.clips.wanted) {
    lines.push('Аудіо-фрагменти цього разу не вирізались — у звіті лишився тільки текст цитат.');
  }

  const unfinished = report.managers.filter((m) => m.partial).map((m) => m.display);
  if (unfinished.length) {
    lines.push(`Частину днів проаналізувати не встигло (${unfinished.join(', ')}) — повторний /globalreport продовжить звідти.`);
  }

  return lines;
}

function deliveryOf(report, built) {
  const url = config.report.siteUrl;
  const lines = summary(report, built);
  if (!url) {
    lines.push('', NOTICES.reportSiteUrlMissing(built.dir));
    return { text: lines.join('\n'), extra: {} };
  }
  lines.push('', url);
  return {
    text: lines.join('\n'),
    extra: { reply_markup: new InlineKeyboard().url(OPEN_BUTTON, url) },
  };
}

async function sendGlobalReport(ctx) {
  const chatId = ctx.chat.id;

  const { report, built } = await withProgress(ctx.api, chatId, 'typing', () => rebuildSite({ analyze: true }), {
    notice: NOTICE,
  });

  const { text, extra } = deliveryOf(report, built);
  await ctx.api.sendMessage(chatId, text, { link_preview_options: { is_disabled: true }, ...extra });
}

async function noteNightlyFailure(err) {
  const described = describeError(err, { action: 'report_site', icon: '⚠️', data: DATA.SITE_STALE });
  console.error(`[globalReport] нічна збірка: ${described.code} інцидент ${described.incident}: ${described.technicalLine}`);
  await recordError(described, { source: 'bot', feature: 'report_site' });
  await alertOnce(ALERT_KEY, {
    active: true,
    reminderMin: NIGHTLY_REMINDER_MIN,
    message: () => alertText(described),
  }).catch((alertErr) => console.error(`[globalReport] алерт не надіслано: ${alertErr.message}`));
}

async function rebuildNightly(now = new Date()) {
  if (inFlight || now.getTime() < nextNightlyAttempt) return;
  if (!nightlyDue(now, await getSiteBuiltThrough())) return;

  nextNightlyAttempt = now.getTime() + NIGHTLY_RETRY_MS;
  console.log(`[globalReport] нічна збірка сайту до ${reportCutoff(now).through}`);
  try {
    const { report, complete } = await rebuildSite({ analyze: true, budgetMs: 0 });
    const tail = complete ? 'повна' : 'неповна, повтор за годину';
    console.log(`[globalReport] нічна збірка готова (${report.period.through}): ${tail}`);
  } catch (err) {
    await noteNightlyFailure(err);
  }
}

function startNightlySiteRebuild() {
  console.log(`[bot] nightly report site rebuild on (after ${String(NIGHTLY_HOUR).padStart(2, '0')}:00 Kyiv, data through yesterday)`);
  setInterval(() => {
    rebuildNightly().catch((e) => console.error(`[globalReport] нічна перевірка впала: ${e.message}`));
  }, NIGHTLY_CHECK_MS);
}

function registerGlobalReport(bot) {
  bot.command('globalreport', sendGlobalReport);
}

export { registerGlobalReport, sendGlobalReport, rebuildSite, startNightlySiteRebuild, nightlyDue, ALL };
