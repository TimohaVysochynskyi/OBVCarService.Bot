import { InlineKeyboard } from 'grammy';
import { buildGlobalReport, ALL } from './globalReportData.js';
import { buildSite } from './globalReportBundle.js';
import { withProgress } from '../../platform/telegram/ui.js';
import { config } from '../../shared/config.js';
import { NOTICES } from '../../shared/errorTexts.js';

const NOTICE = '⏳ Звіт за весь період готується. Перший раз це займає кілька хвилин.';
const OPEN_BUTTON = '📊 Відкрити звіт';

function summary(report, built) {
  const t = report.totals;
  const lines = [
    '📊 Звіт за весь період оновлено',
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

  const { report, built } = await withProgress(
    ctx.api,
    chatId,
    'typing',
    async () => {
      const fresh = await buildGlobalReport({ analyze: true });
      return { report: fresh, built: await buildSite(fresh) };
    },
    { notice: NOTICE }
  );

  const { text, extra } = deliveryOf(report, built);
  await ctx.api.sendMessage(chatId, text, { link_preview_options: { is_disabled: true }, ...extra });
}

function registerGlobalReport(bot) {
  bot.command('globalreport', sendGlobalReport);
}

export { registerGlobalReport, sendGlobalReport, ALL };
