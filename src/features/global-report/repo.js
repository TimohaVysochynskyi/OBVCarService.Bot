import { BLOCKED_FILTER, HAS_TEXT, IS_PERSON, KYIV_MONTH, NOT_BLOCKED_FILTER, PERSONAL_EXTENSIONS, SALES_FILTER, startedBefore } from '../../platform/db/filters.js';
import { pool } from '../../platform/db/pool.js';
import { getState, setState } from '../../platform/db/state.js';

async function getGlobalTotals(until = null) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS calls,
            COALESCE(SUM(duration_sec), 0)::int AS seconds,
            MIN(start_time) AS "firstCall",
            MAX(start_time) AS "lastCall",
            COUNT(DISTINCT manager_name) FILTER (WHERE ${IS_PERSON})::int AS managers
     FROM calls WHERE ${HAS_TEXT} AND ${startedBefore('$1')}`,
    [until]
  );
  return rows[0];
}

async function getMonthlyPurposeBreakdown(until = null) {
  const { rows } = await pool.query(
    `SELECT manager_name AS "managerName", ${KYIV_MONTH} AS month,
            COALESCE(call_purpose, 'sales') AS purpose, COUNT(*)::int AS count
     FROM calls WHERE ${HAS_TEXT} AND ${startedBefore('$1')}
     GROUP BY 1, 2, 3`,
    [until]
  );
  return rows;
}

async function getMonthlySalesStats(until = null) {
  const { rows } = await pool.query(
    `SELECT manager_name AS "managerName", ${KYIV_MONTH} AS month,
            COUNT(*) FILTER (WHERE ${SALES_FILTER})::int AS "salesCount",
            COUNT(*) FILTER (WHERE is_success AND ${SALES_FILTER})::int AS "successCount",
            COUNT(*) FILTER (WHERE ${SALES_FILTER} AND (${NOT_BLOCKED_FILTER} OR is_success))::int AS "reachableCount",
            ROUND(AVG(communication_score) FILTER (WHERE ${SALES_FILTER})::numeric, 1) AS "avgScore",
            COUNT(*) FILTER (WHERE deal_blocker = 'no_slot')::int AS "blockedNoSlot",
            COUNT(*) FILTER (WHERE deal_blocker = 'no_parts')::int AS "blockedNoParts",
            COUNT(*) FILTER (WHERE deal_blocker = 'out_of_scope')::int AS "blockedOutOfScope"
     FROM calls WHERE ${HAS_TEXT} AND ${startedBefore('$1')}
     GROUP BY 1, 2`,
    [until]
  );
  return rows;
}

async function getWeakStageCounts(until = null) {
  const { rows } = await pool.query(
    `SELECT manager_name AS "managerName", weakest_stage AS stage, COUNT(*)::int AS count
     FROM calls
     WHERE ${HAS_TEXT} AND ${SALES_FILTER} AND ${NOT_BLOCKED_FILTER} AND weakest_stage IS NOT NULL
       AND ${startedBefore('$1')}
     GROUP BY 1, 2`,
    [until]
  );
  return rows;
}

async function getAllBlockedCalls(until = null) {
  const { rows } = await pool.query(
    `SELECT general_call_id AS "generalCallId", start_time AS "startTime", manager_name AS "managerName",
            deal_blocker AS blocker, deal_blocker_reason AS reason, deal_blocker_quote AS quote,
            client_number AS "clientNumber", client_name AS "clientName", is_success AS "isSuccess"
     FROM calls
     WHERE ${BLOCKED_FILTER} AND ${startedBefore('$1')}
     ORDER BY start_time ASC`,
    [until]
  );
  return rows;
}

async function getDeclineReasonCounts(until = null) {
  const { rows } = await pool.query(
    `SELECT 'service' AS side, deal_blocker_reason AS reason, COUNT(*)::int AS count
     FROM calls WHERE ${BLOCKED_FILTER} AND deal_blocker_reason IS NOT NULL AND ${startedBefore('$1')}
     GROUP BY deal_blocker_reason
     UNION ALL
     SELECT 'client' AS side, client_decline_reason AS reason, COUNT(*)::int AS count
     FROM calls WHERE client_decline_reason IS NOT NULL AND ${startedBefore('$1')}
     GROUP BY client_decline_reason
     ORDER BY count DESC`,
    [until]
  );
  return rows;
}

async function getDeclineCoverage(until = null) {
  const { rows } = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE ${SALES_FILTER} AND is_success IS NOT TRUE)::int AS "notBooked",
            COUNT(*) FILTER (WHERE ${SALES_FILTER} AND is_success IS NOT TRUE AND ${BLOCKED_FILTER})::int AS "notBookedBlocked",
            COUNT(*) FILTER (WHERE client_decline_reason IS NOT NULL)::int AS "clientExplained",
            COUNT(*) FILTER (WHERE ${SALES_FILTER} AND is_success IS NOT TRUE AND ${NOT_BLOCKED_FILTER} AND client_decline_reason IS NULL)::int AS "unchecked",
            COUNT(*) FILTER (WHERE deal_blocker IS NULL AND is_success IS NOT TRUE)::int AS "blockerUnchecked"
     FROM calls WHERE ${HAS_TEXT} AND ${startedBefore('$1')}`,
    [until]
  );
  return rows[0];
}

async function getLineBreakdown(until = null) {
  const { rows } = await pool.query(
    `SELECT internal_number AS "number", ${KYIV_MONTH} AS month,
            COUNT(*)::int AS calls,
            COUNT(*) FILTER (WHERE direction = 'in')::int AS incoming,
            COUNT(*) FILTER (WHERE direction = 'out')::int AS outgoing,
            COUNT(*) FILTER (WHERE ${SALES_FILTER})::int AS sales,
            COUNT(*) FILTER (WHERE is_success AND ${SALES_FILTER})::int AS success
     FROM calls
     WHERE ${HAS_TEXT} AND internal_number IS NOT NULL AND internal_number <> '' AND ${startedBefore('$1')}
     GROUP BY 1, 2`,
    [until]
  );
  return rows;
}

async function getLineManagerBreakdown(until = null) {
  const { rows } = await pool.query(
    `SELECT internal_number AS "number", manager_name AS "manager", ${KYIV_MONTH} AS month,
            COUNT(*)::int AS calls,
            COUNT(*) FILTER (WHERE direction = 'in')::int AS incoming,
            COUNT(*) FILTER (WHERE direction = 'out')::int AS outgoing,
            COUNT(*) FILTER (WHERE ${SALES_FILTER})::int AS sales,
            COUNT(*) FILTER (WHERE is_success AND ${SALES_FILTER})::int AS success
     FROM calls
     WHERE ${HAS_TEXT} AND internal_number IS NOT NULL AND internal_number <> '' AND ${startedBefore('$1')}
     GROUP BY 1, 2, 3`,
    [until]
  );
  return rows;
}

async function getPurposeDirectionSplit(until = null) {
  const { rows } = await pool.query(
    `SELECT COALESCE(call_purpose, 'sales') AS purpose,
            COUNT(*) FILTER (WHERE direction = 'in')::int AS incoming,
            COUNT(*) FILTER (WHERE direction = 'out')::int AS outgoing,
            COUNT(*) FILTER (WHERE direction IS NULL)::int AS unknown
     FROM calls WHERE ${HAS_TEXT} AND ${startedBefore('$1')}
     GROUP BY 1`,
    [until]
  );
  return rows;
}

async function getIntroBreakdown(until = null) {
  const { rows } = await pool.query(
    `SELECT manager_name AS "manager", ${KYIV_MONTH} AS month,
            COUNT(*) FILTER (WHERE intro_name IS NOT NULL)::int AS checked,
            COUNT(*) FILTER (WHERE intro_name IS NOT NULL AND direction = 'in')::int AS "checkedIn",
            COUNT(*) FILTER (WHERE intro_name IS NOT NULL AND direction = 'out')::int AS "checkedOut",
            COUNT(*) FILTER (WHERE intro_name)::int AS "withName",
            COUNT(*) FILTER (WHERE intro_company)::int AS "withCompany",
            COUNT(*) FILTER (WHERE intro_name AND intro_company)::int AS "withBoth",
            COUNT(*) FILTER (WHERE intro_name AND direction = 'in')::int AS "withNameIn",
            COUNT(*) FILTER (WHERE intro_name AND direction = 'out')::int AS "withNameOut"
     FROM calls
     WHERE ${HAS_TEXT} AND internal_number = ANY($1)
       AND manager_name IS NOT NULL AND manager_name <> '' AND ${startedBefore('$2')}
     GROUP BY 1, 2`,
    [PERSONAL_EXTENSIONS, until]
  );
  return rows;
}

async function getManagerDailyTrend(until = null) {
  const { rows } = await pool.query(
    `SELECT manager_name AS manager,
            to_char(start_time AT TIME ZONE 'Europe/Kyiv', 'YYYY-MM-DD') AS day,
            COUNT(*) FILTER (WHERE ${SALES_FILTER})::int AS sales,
            COUNT(*) FILTER (WHERE is_success AND ${SALES_FILTER})::int AS success,
            COUNT(*) FILTER (WHERE ${SALES_FILTER} AND (${NOT_BLOCKED_FILTER} OR is_success))::int AS reachable,
            ROUND(AVG(communication_score) FILTER (WHERE ${SALES_FILTER})::numeric, 1) AS "avgScore"
     FROM calls
     WHERE ${HAS_TEXT} AND manager_name IS NOT NULL AND manager_name <> '' AND manager_name !~ '^[0-9]+$'
       AND ${startedBefore('$1')}
     GROUP BY 1, 2
     ORDER BY 2`,
    [until]
  );
  return rows;
}

async function getSiteBuiltThrough() {
  return getState('report_site_built_through');
}

async function markSiteBuiltThrough(day) {
  await setState('report_site_built_through', day);
}

export {
  getSiteBuiltThrough,
  markSiteBuiltThrough,
  getGlobalTotals,
  getMonthlyPurposeBreakdown,
  getMonthlySalesStats,
  getWeakStageCounts,
  getAllBlockedCalls,
  getDeclineReasonCounts,
  getDeclineCoverage,
  getLineBreakdown,
  getLineManagerBreakdown,
  getPurposeDirectionSplit,
  getIntroBreakdown,
  getManagerDailyTrend,
};
