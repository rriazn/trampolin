const { getCompetitionById } = require("../services/db/competitions.crud");
const { getGroupById } = require("../services/db/groups.crud");
const { getRoundByIdWithCompGroupInfo, getInProgressRoundsForUser } = require("../services/db/rounds.crud");
const { getAssignmentsForUser, getAssignmentWithInfo } = require("../services/db/panels.crud");
const { getAttemptContext } = require("../services/db/entries.crud");
const { addAttemptScoreDB, addAllElementScoresDB } = require("../services/db/scores.crud");
const { getRefereeRoundInfo } = require("../services/rounds.service");
const { renderNotFound } = require("../services/errors.service");
const { recomputeAttemptCompletion, getAttemptLabel, getRunProgressForRound } = require("../services/attempts.service");
const { getCurrentRound, getStartingGroupInfo, collapseByStartingGroup } = require("../services/starting-groups.service");
const { isWithinRange, rangeErrorMessage, scoreDecimals, maxScoreFor, isJudgeDone } = require("../services/helpers/referee.helpers");
const { parseAndValidateElementScores, parseAndValidate11thScore, parseMissingSkillDeduction } = require("../services/scoring.service");

exports.getRefereeDashboard = (req, res) => {
    const userId = req.session.user.id;
    const rounds = getInProgressRoundsForUser(userId);
    res.render('referee/dashboard', { rounds: collapseByStartingGroup(rounds) });
};

exports.getRound = (req, res) => {
    const { cid, gid, rid } = req.params;
    const userId = req.session.user.id;

    const competition = getCompetitionById(cid);
    if (!competition) return renderNotFound(res, req.t('errors:notFound.competition'));

    const group = getGroupById(gid);
    if (!group) return renderNotFound(res, req.t('errors:notFound.group'));

    const urlRound = getRoundByIdWithCompGroupInfo(rid, gid);
    if (!urlRound) return renderNotFound(res, req.t('errors:notFound.round'));

    // in a starting group the current athlete can belong to another member round, whose group names the header
    const round = getCurrentRound(urlRound);
    const startingGroup = getStartingGroupInfo(round);

    const assignments = getAssignmentsForUser(round.competition_id, userId);

    if (round.status !== 'in_progress' || !round.current_attempt_id) {
        return res.render('referee/round', { round, startingGroup, attempt: null, inputs: [], state: 'not_started' });
    }
    if (assignments.length === 0) {
        return res.render('referee/round', { round, startingGroup, attempt: null, inputs: [], state: 'no_assignment' });
    }

    const runProgress = getRunProgressForRound(round);

    // the judge pressed Next for this athlete, a different current attempt means the head judge moved on
    if (req.session.refereeNextAttemptId === round.current_attempt_id) {
        return res.render('referee/round', { round, startingGroup, attempt: null, inputs: [], state: 'waiting', attemptId: round.current_attempt_id, runProgress });
    }
    delete req.session.refereeNextAttemptId;

    const { attempt, inputs } = getRefereeRoundInfo(round, userId);

    const attemptLabel = getAttemptLabel(round, attempt.attempt_number, req.t);
    res.render('referee/round', { round, startingGroup, attempt, attemptLabel, inputs, state: 'active', canNext: isJudgeDone(inputs), runProgress });
};

const roundUrlFor = (ctx) => `/referee/competitions/${ctx.competitionId}/groups/${ctx.groupId}/rounds/${ctx.roundId}`;

exports.postNext = (req, res) => {
    const userId = req.session.user.id;
    const ctx = getAttemptContext(req.body.attemptId);
    if (!ctx)
        return renderNotFound(res, req.t('errors:notFound.attempt'));

    if (getAssignmentsForUser(ctx.competitionId, userId).length === 0)
        return res.status(403).send(req.t('referee:errors.forbidden'));

    const round = getRoundByIdWithCompGroupInfo(ctx.roundId, ctx.groupId);
    if (round.status !== 'in_progress' || round.current_attempt_id !== ctx.attemptId) {
        req.session.flash = { error: req.t('referee:errors.notCurrentAttempt') };
        return res.redirect(roundUrlFor(ctx));
    }

    const { inputs } = getRefereeRoundInfo(round, userId);
    if (!isJudgeDone(inputs)) {
        req.session.flash = { error: req.t('referee:errors.scoresMissing') };
        return res.redirect(roundUrlFor(ctx));
    }

    req.session.refereeNextAttemptId = ctx.attemptId;
    res.redirect(roundUrlFor(ctx));
};

exports.postBack = (req, res) => {
    const ctx = getAttemptContext(req.body.attemptId);
    if (!ctx)
        return renderNotFound(res, req.t('errors:notFound.attempt'));

    delete req.session.refereeNextAttemptId;
    res.redirect(roundUrlFor(ctx));
};

exports.postScore = (req, res) => {
    const { attemptId, judgeRoleId, score } = req.body;
    const userId = req.session.user.id;

    const ctx = getAttemptContext(attemptId);
    if (!ctx)
        return renderNotFound(res, req.t('errors:notFound.attempt'));

    const assignment = getAssignmentWithInfo(ctx.competitionId, userId, judgeRoleId);
    if (!assignment)
        return res.status(403).send(req.t('referee:errors.forbidden'));
    if (assignment.granularity !== 'attempt')
        return res.status(400).send(req.t('referee:errors.wrongGranularityAttempt'));
    if (ctx.elementCount === 0 && assignment.roleKey !== 'head_judge') {
        return res.status(400).send(req.t('referee:errors.noSkillsPerformed'));
    }

    const parsed = parseFloat(score);
    const limits = { ...assignment, score_max: maxScoreFor(assignment.roleKey, assignment.score_max, ctx.elementCount) };
    if (isNaN(parsed) || !isWithinRange(parsed, limits)) {
        return res.status(400).send(rangeErrorMessage(limits, req.t));
    }

    addAttemptScoreDB(attemptId, assignment.assignment_id, assignment.judge_role_id, parsed);

    recomputeAttemptCompletion(attemptId, ctx.panelTemplateId);

    req.session.flash = { success: req.t('referee:flash.scoreSaved', { score: parsed.toFixed(scoreDecimals(assignment.roleKey)) }) };
    res.redirect(`/referee/competitions/${ctx.competitionId}/groups/${ctx.groupId}/rounds/${ctx.roundId}`);
};

exports.postElementScores = (req, res) => {
    const { attemptId, judgeRoleId } = req.body;
    const userId = req.session.user.id;

    const ctx = getAttemptContext(attemptId);
    if (!ctx)
        return renderNotFound(res, req.t('errors:notFound.attempt'));

    const assignment = getAssignmentWithInfo(ctx.competitionId, userId, judgeRoleId);
    if (!assignment)
        return res.status(403).send(req.t('referee:errors.forbidden'));
    if (assignment.granularity !== 'element')
        return res.status(400).send(req.t('referee:errors.wrongGranularityElement'));

    let parsedValues;
    try {
        parsedValues = parseAndValidateElementScores(assignment, ctx.elementCount, req.body, req.t);
    }
    catch (err) {
        return res.status(400).send(err.message);
    }

    // 11th line: landing or bonus
    try {
        const val_11 = parseAndValidate11thScore(assignment, ctx.elementCount, req.body.element_11, req.t);
        if (val_11 != null)
            parsedValues.push(val_11);
    }
    catch (err) {
        return res.status(400).send(err.message);
    }

    // 12th line: missing compulsory skill deduction (difficulty only)
    try {
        const val_12 = parseMissingSkillDeduction(assignment, ctx.elementCount, req.body.element_12, req.t);
        if (val_12 != null)
            parsedValues.push(val_12);
    }
    catch (err) {
        return res.status(400).send(err.message);
    }

    addAllElementScoresDB(parsedValues, attemptId, assignment.assignment_id, assignment.judge_role_id);

    recomputeAttemptCompletion(attemptId, ctx.panelTemplateId);

    req.session.flash = { success: req.t('referee:flash.scoresSaved') };
    res.redirect(`/referee/competitions/${ctx.competitionId}/groups/${ctx.groupId}/rounds/${ctx.roundId}`);
};