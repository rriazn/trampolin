const { getAssignmentForCompetition } = require("./db/panels.crud");
const {
  getScoresForAttempt, getScoresForAssignment, getElementScoresForAttempt, getAttemptElementCount,
} = require("./db/scores.crud");
const {
  getEntryIdsForRound, addAttemptsDB, getOrderedAttemptIdsForRounds, getRunOrderRowsForRounds, updateAttemptStatusDB, getRoundAttemptCount,
} = require("./db/entries.crud");
const { getAttemptNamesForRound, getAttemptNameDB, saveAttemptNamesDB } = require("./db/attempt-names.crud");
const { loadPanelSlots } = require("./panels.service");
const { computeAttemptScore } = require("./scoring.service");
const { getRunRounds } = require("./starting-groups.service");



exports.loadAttemptScoreMaps = (attemptId) => {
  const scoresByJudgeRoleId = new Map();
  for (const row of getScoresForAttempt(attemptId)) {
    if (!scoresByJudgeRoleId.has(row.judge_role_id)) scoresByJudgeRoleId.set(row.judge_role_id, []);
    scoresByJudgeRoleId.get(row.judge_role_id).push(row.score);
  }
  const elementScores = getElementScoresForAttempt(attemptId);
  const elementScoresByJudgeRoleId = new Map();
  const elementScoresByAssignment = new Map();
  for (const row of elementScores) {
    if (!elementScoresByJudgeRoleId.has(row.judge_role_id)) elementScoresByJudgeRoleId.set(row.judge_role_id, new Map());
    const byElement = elementScoresByJudgeRoleId.get(row.judge_role_id);
    if (!byElement.has(row.element_number)) byElement.set(row.element_number, []);
    byElement.get(row.element_number).push(row.value);

    if (!elementScoresByAssignment.has(row.judge_role_id)) elementScoresByAssignment.set(row.judge_role_id, new Map());
    const byAssignment = elementScoresByAssignment.get(row.judge_role_id);
    if (!byAssignment.has(row.panel_assignment_id)) byAssignment.set(row.panel_assignment_id, new Map());
    byAssignment.get(row.panel_assignment_id).set(row.element_number, row.value);
  }
  return { scoresByJudgeRoleId, elementScoresByJudgeRoleId, elementScoresByAssignment };
};

// breakdown is computeAttemptScore's result, already computed by the caller, so this never re-derives element-role scoring on its own
exports.loadJudgeSubmissionStatus = (panelTemplateId, competitionId, attemptId, breakdown) => {
  if (!panelTemplateId) return [];
  const assignments = getAssignmentForCompetition(competitionId, panelTemplateId);

  const scoresByAssignment = new Map();
  for (const row of getScoresForAssignment(attemptId)) {
    scoresByAssignment.set(row.panel_assignment_id, row.score);
  }
  const breakdownByRoleKey = new Map((breakdown || []).map(b => [b.judgeRoleKey, b]));

  const byRole = new Map();
  for (const a of assignments) {
    if (!byRole.has(a.role_key)) byRole.set(a.role_key, { key: a.role_key, name: a.role_name, granularity: a.granularity, judges: [] });
    if (a.granularity === 'element') {
      const roleBreakdown = breakdownByRoleKey.get(a.role_key);
      const personal = roleBreakdown?.perJudge?.find(pj => pj.assignmentId === a.assignment_id);
      byRole.get(a.role_key).judges.push({
        name: a.judge_name,
        submittedCount: personal?.submittedCount ?? 0,
        isDone: personal?.isComplete ?? false,
        value: personal?.value ?? null,
      });
    } else {
      const score = scoresByAssignment.has(a.assignment_id) ? scoresByAssignment.get(a.assignment_id) : null;
      byRole.get(a.role_key).judges.push({ name: a.judge_name, submittedCount: score !== null ? 1 : 0, isDone: score !== null, value: score });
    }
  }
  return [...byRole.values()];
};

exports.recomputeAttemptCompletion = (attemptId, panelTemplateId) => {
  const attempt = getAttemptElementCount(attemptId);
  const panelSlots = loadPanelSlots(panelTemplateId);
  const { scoresByJudgeRoleId, elementScoresByJudgeRoleId, elementScoresByAssignment } = exports.loadAttemptScoreMaps(attemptId);
  const result = computeAttemptScore(panelSlots, scoresByJudgeRoleId, elementScoresByJudgeRoleId, attempt.element_count, elementScoresByAssignment);
  updateAttemptStatusDB(result.isComplete, attemptId);
  return result;
};

exports.normalizeAttemptCount = (attemptCount) => Math.min(Math.max(parseInt(attemptCount) || 2, 1), 20);

exports.createAttempts = (rid, attemptCount) => {
    const count = exports.normalizeAttemptCount(attemptCount);
    const entries = getEntryIdsForRound(rid);
    addAttemptsDB(entries, count);
    return count;
};

// gives every entry all attempts the round already has, so a late athlete is not skipped
exports.fillMissingAttempts = (rid) => {
    const count = getRoundAttemptCount(rid);
    if (count > 0) addAttemptsDB(getEntryIdsForRound(rid), count);
};

// roundIds are the rounds that run together, a single round is a list of one
exports.getPreviousAttemptIndex = (roundIds, currentAttemptId) => {
    const order = getOrderedAttemptIdsForRounds(roundIds);
    const currentIndex = currentAttemptId ? order.indexOf(currentAttemptId) : order.length;
    const previousIndex = currentIndex - 1;
    return { order, previousIndex };
};

// where the current routine sits in the whole run, null when there is no current routine in it
exports.getRunProgress = (roundIds, currentAttemptId) => {
    if (!currentAttemptId) return null;
    const rows = getRunOrderRowsForRounds(roundIds);
    const index = rows.findIndex(r => r.attempt_id === currentAttemptId);
    if (index < 0) return null;

    const attemptNumber = rows[index].attempt_number;
    const total = rows.length;
    return {
        position: index + 1,
        total,
        // width counts finished routines, the current one is still being judged
        percent: Math.round((index / total) * 100),
        attemptNumber,
        attemptCount: Math.max(...rows.map(r => r.attempt_number)),
        currentPass: rows
            .filter(r => r.attempt_number === attemptNumber)
            .map(r => ({ ...r, isCurrent: r.attempt_id === currentAttemptId })),
    };
};

// progress of the run the round belongs to, a starting group counts as one run
exports.getRunProgressForRound = (round) => exports.getRunProgress(getRunRounds(round).map(r => r.id), round.current_attempt_id);

exports.MAX_ATTEMPT_NAME_LENGTH = 40;

// labels are plain text, views and the PDF escape on output, so i18next must not escape a custom name a second time
const LABEL_OPTIONS = { interpolation: { escapeValue: false } };

// the first attempt of a multi-attempt sum round is the compulsory routine, every other one is voluntary
exports.defaultAttemptNameKey = (scoringMode, attemptCount, number) => {
    return scoringMode === 'sum' && attemptCount > 1 && number === 1 ? 'compulsory' : 'voluntary';
};

// the single place that builds a name entry, so the list and the one label lookup cannot drift apart
function buildAttemptName(round, attemptCount, number, customName, t) {
    const defaultName = t('common:attemptName.' + exports.defaultAttemptNameKey(round.scoring_mode, attemptCount, number));
    const isCustom = customName !== undefined;
    const name = isCustom ? customName : defaultName;
    return { number, name, label: t('common:attemptName.label', { number, name, ...LABEL_OPTIONS }), isCustom, defaultName };
}

exports.getAttemptNames = (round, t) => {
    const attemptCount = getRoundAttemptCount(round.id);
    const custom = new Map(getAttemptNamesForRound(round.id).map(r => [r.attempt_number, r.name]));
    const names = [];
    for (let number = 1; number <= attemptCount; number++) {
        names.push(buildAttemptName(round, attemptCount, number, custom.get(number), t));
    }
    return names;
};

exports.getAttemptLabel = (round, number, t) => {
    const customName = getAttemptNameDB(round.id, number);
    return buildAttemptName(round, getRoundAttemptCount(round.id), number, customName, t).label;
};

// a name is one line of plain text, control characters and line breaks become spaces
exports.normalizeAttemptName = (value) => {
    return String(value ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim();
};

exports.saveAttemptNames = (round, body) => {
    const attemptCount = getRoundAttemptCount(round.id);
    if (attemptCount === 0) return { error: 'noAttempts' };
    const names = [];
    for (let number = 1; number <= attemptCount; number++) {
        const name = exports.normalizeAttemptName(body?.['name_' + number]);
        // count characters, not UTF-16 units, so an emoji is one
        if (Array.from(name).length > exports.MAX_ATTEMPT_NAME_LENGTH) return { error: 'tooLong' };
        names.push({ number, name });
    }
    saveAttemptNamesDB(round.id, names, attemptCount);
    return { saved: attemptCount };
};
