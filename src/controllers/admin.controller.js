const { getAdminStats, fileNameSlug } = require("../services/helpers/admin.helpers");
const { getCompetitionById, getTopCompetitions, getCompetitions, createCompetitionDB, updateCompetitionDB, updateCompetitionStatusDB, deleteCompetitionDB } = require("../services/db/competitions.crud");
const { getGroupsByCompetition, getGroupsRoundCount, addGroupDB, deleteGroupDB, getGroupById, updateGroupDB } = require("../services/db/groups.crud");
const { getPanels, getAssignedCount, addAssignment, getAssignmentById, checkAlreadyAssigned } = require("../services/db/panels.crud");
const { validateCompetitionInput, canChangeCompetitionType } = require("../services/competitions.service");
const { getJudgesForCompetition, resolveAssignmentGroup, removeJudgeFromRole } = require("../services/panels.service");
const { getSportsmenByCompetition, addSportsmanDB, getSportsmenById, updateSportsmanDB, deleteSportsmanDB, getAvailableSportsmen } = require("../services/db/sportsmen.crud");
const { deleteUserDB, getUsers, getUserById, getUserTokenVersion } = require("../services/db/users.crud");
const { createUsersXlsx, isXlsxBuffer, parseUsersXlsx, createSportsmenXlsx, parseSportsmenXlsx, MAX_IMPORT_ROWS } = require("../services/files.service");
const { createUser, updateUser } = require("../services/users.service");
const { parseSportsmanInput } = require("../services/sportsmen.service");
const { competitorName } = require("../services/helpers/competitor.helpers");
const { orderAvailableByPreviousRound, randomizeEntryOrder } = require("../services/entries.service");
const { isGroupStructureLocked } = require("../services/starting-groups.service");
const { createAttempts, fillMissingAttempts, normalizeAttemptCount, getAttemptNames, saveAttemptNames, MAX_ATTEMPT_NAME_LENGTH } = require("../services/attempts.service");
const { getRoundsByGroup, addRoundDB, deleteRoundDB, getRoundByIdWithCompGroupInfo, getPreviousRoundInfo, getRoundById } = require("../services/db/rounds.crud");
const { getEntriesWithAttemptsInfo, getRoundAttemptCount, addEntryDB, getEntryMaxOrder, addAllEntriesDB, deleteEntryDB } = require("../services/db/entries.crud");
const { renderNotFound } = require("../services/errors.service");

// Dashboard
exports.getDashboard = async (req, res) => {
    const stats = getAdminStats();
    const competitions = getTopCompetitions(5);
    res.render('admin/dashboard', { stats, competitions });
};

// Users
exports.getUsers = async (req, res) => {
    const users = getUsers();
    res.render('admin/users', { users });
};

exports.exportUsers = async (req, res) => {
    const users = getUsers();
    const buf = createUsersXlsx(users);
    res.setHeader('Content-Disposition', 'attachment; filename="referees.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
};

exports.getNewUserForm = async (req, res) => {
    res.render('admin/user-form', { user: null, action: '/admin/users' });
};

exports.getEditUserForm = async (req, res) => {
    const user = getUserById(req.params.id);
    if (!user) 
        return renderNotFound(res, req.t('errors:notFound.generic'));
    res.render('admin/user-form', { user, action: `/admin/users/${user.id}` });
};

exports.addUser = async (req, res) => {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password) {
        return res.status(400).render('admin/user-form', {
        user: null, action: '/admin/users',
        error: req.t('admin:userForm.errors.required'),
        });
    }
    try {
        await createUser(name, email, password, role);
    } catch {
        return res.status(422).render('admin/user-form', {
        user: null, action: '/admin/users',
        error: req.t('admin:userForm.errors.emailInUse'),
        });
    }
    req.session.flash = { success: req.t('admin:flash.users.created', { name }) };
    res.redirect('/admin/users');
};

exports.updateUser = async (req, res) => {
    const { name, email, password, role } = req.body;
    const action = `/admin/users/${req.params.id}`;
    const user = getUserById(req.params.id);
    if (!user) 
        return renderNotFound(res, req.t('errors:notFound.generic'));
    if (!name || !email) {
        return res.status(400).render('admin/user-form', {
        user, action, error: req.t('admin:userForm.errors.requiredNameEmail'),
        });
    }
    try {
        await updateUser(req.params.id, name, email, password, role);
    } catch {
        return res.status(422).render('admin/user-form', {
        user, action, error: req.t('admin:userForm.errors.emailInUse'),
        });
    }
    // keep the acting session alive since its own password change just bumped token_version
    if (password && req.session.user && req.session.user.id === Number(req.params.id)) {
        req.session.tokenVersion = getUserTokenVersion(req.params.id);
    }
    req.session.flash = { success: req.t('admin:flash.users.updated') };
    res.redirect('/admin/users');
};

exports.uploadUsers = async (req, res) => {
    if (!req.file) {
        req.session.flash = { error: req.t('admin:users.errors.noFile') };
        return res.redirect('/admin/users');
    }
    if (!(await isXlsxBuffer(req.file.buffer))) {
        req.session.flash = { error: req.t('admin:users.errors.invalidFileType') };
        return res.redirect('/admin/users');
    }
    const { created, skipped, truncated } = await parseUsersXlsx(req.file.buffer);
    const message = req.t('admin:flash.users.importComplete', { created, skipped });
    req.session.flash = { success: truncated ? `${message} ${req.t('admin:flash.importTruncated', { count: MAX_IMPORT_ROWS })}` : message };
    res.redirect('/admin/users');
};

exports.deleteUser = async (req, res) => {
    deleteUserDB(req.params.id);
    req.session.flash = { success: req.t('admin:flash.users.deleted') };
    res.redirect('/admin/users');
};

// Competitions
exports.getCompetitions = async (req, res) => {
    const competitions = getCompetitions();
    res.render('admin/competitions', { competitions });
};

exports.getNewCompetitionForm = async (req, res) => {
    const panelTemplates = getPanels();
    res.render('admin/competition-form', { competition: null, action: '/admin/competitions', panelTemplates, typeLocked: false });
};

exports.addCompetition = async (req, res) => {
    const { name, date, type, panel_template_id } = req.body;
    const { error, values } = validateCompetitionInput({ name, type, panelTemplateId: panel_template_id });
    if (error) {
        return res.status(400).render('admin/competition-form', {
        competition: null, action: '/admin/competitions', panelTemplates: getPanels(), typeLocked: false,
        error: req.t(`admin:competitionForm.errors.${error}`),
        });
    }
    createCompetitionDB(values.name, date, values.panelTemplateId, values.type);
    req.session.flash = { success: req.t('admin:flash.competitions.created', { name: values.name }) };
    res.redirect('/admin/competitions');
};

exports.getEditCompetitionForm = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.generic'));
    const panelTemplates = getPanels();
    res.render('admin/competition-form', {
        competition, action: `/admin/competitions/${competition.id}`, panelTemplates,
        typeLocked: !canChangeCompetitionType(competition.id),
    });
};

exports.updateCompetition = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition)
        return renderNotFound(res, req.t('errors:notFound.generic'));
    const { name, date, type, panel_template_id } = req.body;
    const { error, values } = validateCompetitionInput({ name, type, panelTemplateId: panel_template_id }, competition);
    if (error) {
        return res.status(400).render('admin/competition-form', {
        competition, action: `/admin/competitions/${competition.id}`, panelTemplates: getPanels(),
        typeLocked: !canChangeCompetitionType(competition.id),
        error: req.t(`admin:competitionForm.errors.${error}`),
        });
    }
    updateCompetitionDB(competition.id, values.name, date, values.panelTemplateId, values.type);
    req.session.flash = { success: req.t('admin:flash.competitions.updated') };
    res.redirect('/admin/competitions');
};

exports.updateCompetitionStatus = async (req, res) => {
    const { status } = req.body;
    if (!['planned', 'active', 'closed'].includes(status))
        return res.status(400).send(req.t('admin:errors.badStatus'));
    updateCompetitionStatusDB(req.params.id, status);
    req.session.flash = { success: req.t('admin:flash.competitions.statusSet', { status: req.t(`common:status.${status}`) }) };
    res.redirect('/admin/competitions');
};

exports.deleteCompetition = async (req, res) => {
    deleteCompetitionDB(req.params.id);
    req.session.flash = { success: req.t('admin:flash.competitions.deleted') };
    res.redirect('/admin/competitions');
};


// Judges
exports.getJudges = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));

    if (!competition.panel_template_id)
        return res.render('admin/judges', { competition, panelTemplate: null, roles: [] });

    const { panelTemplate, groups: roles } = getJudgesForCompetition(competition);
    res.render('admin/judges', { competition, panelTemplate, roles });
};

exports.addJudge = async (req, res) => {
    const { judge_role_id, user_id } = req.body;
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));

    const group = resolveAssignmentGroup(competition.panel_template_id, Number(judge_role_id));
    if (!group)
        return res.status(400).send(req.t('admin:judges.errors.unknownRole'));
    const anchor = `#role-${group.groupKey}`;

    // A user may only hold one role per competition
    const alreadyAssignedElsewhere = checkAlreadyAssigned(competition.id, user_id, group.judgeRoleIds)
    if (alreadyAssignedElsewhere) {
        req.session.flash = { error: req.t('admin:judges.errors.alreadyAssignedElsewhere') };
        return res.redirect(`/admin/competitions/${competition.id}/judges${anchor}`);
    }
    const fullyAssignedCount = getAssignedCount(competition.id, group.judgeRoleIds);
    if (fullyAssignedCount >= group.required) {
        req.session.flash = { error: req.t('admin:judges.errors.roleFullyStaffed', { roleNames: group.roleKeys.map(k => req.t('common:judgeRoles.' + k)).join(' & ') }) };
        return res.redirect(`/admin/competitions/${competition.id}/judges${anchor}`);
    }
    try {
        addAssignment(competition.id, user_id, group.judgeRoleIds);
        req.session.flash = { success: req.t('admin:flash.judges.assigned') };
    } catch {
        req.session.flash = { error: req.t('admin:judges.errors.alreadyAssignedToRole') };
    }
    res.redirect(`/admin/competitions/${competition.id}/judges${anchor}`);
};

exports.removeJudge = async (req, res) => {
    const competition = getCompetitionById(req.params.id)
    if (!competition)
        return renderNotFound(res, req.t('errors:notFound.competition'));

    const assignment = getAssignmentById(req.params.assignmentId, competition.id);
    if (!assignment)
        return renderNotFound(res, req.t('errors:notFound.assignment'));

    const group = resolveAssignmentGroup(competition.panel_template_id, assignment.judge_role_id);
    const anchor = group ? `#role-${group.groupKey}` : '';
    removeJudgeFromRole(group, assignment.id, competition.id, assignment.user_id);
    req.session.flash = { success: req.t('admin:flash.judges.unassigned') };
    res.redirect(`/admin/competitions/${req.params.id}/judges${anchor}`);
};


// Sportsmen
exports.getSportsmen = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const sportsmen = getSportsmenByCompetition(req.params.id);
    res.render('admin/sportsmen', { competition, sportsmen });
};

exports.exportSportsmen = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const buf = createSportsmenXlsx(competition.id, req.language);
    res.setHeader('Content-Disposition', `attachment; filename="sportsmen-${fileNameSlug(competition.name, 'competition')}.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
};

exports.getNewSportsmanForm = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const groups = getGroupsByCompetition(req.params.id);
    res.render('admin/sportsman-form', {
        sportsman: null,
        competition,
        groups,
        action: `/admin/competitions/${req.params.id}/sportsmen`,
    });
};

exports.addSportsman = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition)
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const { error, values } = parseSportsmanInput(req.body, competition);
    if (error) {
        return res.status(400).render('admin/sportsman-form', {
            sportsman: null, competition, groups: getGroupsByCompetition(req.params.id),
            action: `/admin/competitions/${req.params.id}/sportsmen`,
            error: req.t(`admin:sportsmanForm.errors.${error}`),
        });
    }
    addSportsmanDB(values.name, values.club, values.gender, values.birth_year, values.routine, req.params.id, values.group_id, values.partner);
    req.session.flash = { success: req.t('admin:flash.sportsmen.added', { name: competitorName(values.name, values.partner.name) }) };
    res.redirect(`/admin/competitions/${req.params.id}/sportsmen`);
};

exports.getEditSportsmanForm = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const sportsman = getSportsmenById(req.params.sid);
    if (!sportsman) 
        return renderNotFound(res, req.t('errors:notFound.sportsman'));
    const groups = getGroupsByCompetition(req.params.id);
    res.render('admin/sportsman-form', {
        sportsman,
        competition,
        groups,
        action: `/admin/competitions/${req.params.id}/sportsmen/${sportsman.id}`,
    });
};

exports.updateSportsman = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition)
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const { error, values } = parseSportsmanInput(req.body, competition);
    if (error) {
        return res.status(400).render('admin/sportsman-form', {
            sportsman: getSportsmenById(req.params.sid), competition, groups: getGroupsByCompetition(req.params.id),
            action: `/admin/competitions/${req.params.id}/sportsmen/${req.params.sid}`,
            error: req.t(`admin:sportsmanForm.errors.${error}`),
        });
    }
    updateSportsmanDB(req.params.sid, values.name, values.club, values.gender, values.birth_year, values.routine, values.group_id, values.partner);
    req.session.flash = { success: req.t('admin:flash.sportsmen.updated') };
    res.redirect(`/admin/competitions/${req.params.id}/sportsmen`);
};

exports.deleteSportsman = async (req, res) => {
    deleteSportsmanDB(req.params.sid);
    req.session.flash = { success: req.t('admin:flash.sportsmen.deleted') };
    res.redirect(`/admin/competitions/${req.params.id}/sportsmen`);
};

exports.uploadSportsmen = async (req, res) => {
    if (!req.file) {
        req.session.flash = { error: req.t('admin:users.errors.noFile') };
        return res.redirect(`/admin/competitions/${req.params.id}/sportsmen`);
    }
    if (!(await isXlsxBuffer(req.file.buffer))) {
        req.session.flash = { error: req.t('admin:users.errors.invalidFileType') };
        return res.redirect(`/admin/competitions/${req.params.id}/sportsmen`);
    }

    const { created, skipped, unknownGroup, truncated } = parseSportsmenXlsx(req.params.id, req.file.buffer);
    const parts = [
        req.t('admin:flash.sportsmen.importAdded', { count: created }),
        req.t('admin:flash.sportsmen.importSkipped', { count: skipped }),
    ];
    if (unknownGroup > 0) parts.push(req.t('admin:flash.sportsmen.importUnknownGroup', { count: unknownGroup }));
    const message = req.t('admin:flash.sportsmen.importComplete', { parts: parts.join(', ') });
    req.session.flash = { success: truncated ? `${message} ${req.t('admin:flash.importTruncated', { count: MAX_IMPORT_ROWS })}` : message };
    res.redirect(`/admin/competitions/${req.params.id}/sportsmen`);
};


// Groups
exports.getGroups = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const groups = getGroupsRoundCount(req.params.id);
    res.render('admin/groups', { competition, groups });
};

exports.addGroup = async (req, res) => {
    const { name, abbreviation } = req.body;
    const competition = getCompetitionById(req.params.id);
    const groups = getGroupsRoundCount(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    if (!name || !name.trim()) {
        return res.status(400).render('admin/groups', { competition, groups, error: req.t('admin:groups.errors.nameRequired') });
    }
    if (!abbreviation || !abbreviation.trim()) {
        return res.status(400).render('admin/groups', { competition, groups, error: req.t('admin:groups.errors.abbreviationRequired') });
    }
    try {
        addGroupDB(name, abbreviation, req.params.id);
    } catch {
        return res.status(422).render('admin/groups', { competition, groups, error: req.t('admin:groups.errors.abbreviationInUse', { abbreviation: abbreviation.trim() }) });
    }
    req.session.flash = { success: req.t('admin:flash.groups.created', { name }) };
    res.redirect(`/admin/competitions/${req.params.id}/groups`);
};

exports.deleteGroup = async (req, res) => {
    if (isGroupStructureLocked(req.params.gid)) {
        req.session.flash = { error: req.t('admin:startingGroups.errors.locked') };
        return res.redirect(`/admin/competitions/${req.params.id}/groups`);
    }
    deleteGroupDB(req.params.gid, req.params.id);
    req.session.flash = { success: req.t('admin:flash.groups.deleted') };
    res.redirect(`/admin/competitions/${req.params.id}/groups`);
};

exports.getEditGroupForm = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.generic'));
    const group = getGroupById(req.params.gid);
    if (!group || group.competition_id !== competition.id)
        return renderNotFound(res, req.t('errors:notFound.group'));

    res.render('admin/group-form', {
        competition, group,
        action: `/admin/competitions/${req.params.id}/groups/${req.params.gid}`,
    });
};

exports.updateGroup = async (req, res) => {
    const competition = getCompetitionById(req.params.id);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.generic'));
    const group = getGroupById(req.params.gid);
    if (!group || group.competition_id !== competition.id)
        return renderNotFound(res, req.t('errors:notFound.group'));

    // re-render the form with what was typed, the id stays the one of the stored group
    const action = `/admin/competitions/${req.params.id}/groups/${req.params.gid}`;
    const submitted = { ...group, name: req.body.name || '', abbreviation: req.body.abbreviation || '' };
    const renderError = (status, error) => res.status(status).render('admin/group-form', { competition, group: submitted, action, error });

    if (!submitted.name.trim())
        return renderError(400, req.t('admin:groups.errors.nameRequired'));
    if (!submitted.abbreviation.trim())
        return renderError(400, req.t('admin:groups.errors.abbreviationRequired'));

    try {
        updateGroupDB(req.params.id, req.params.gid, submitted.name, submitted.abbreviation);
    } catch {
        return renderError(422, req.t('admin:groups.errors.abbreviationInUse', { abbreviation: submitted.abbreviation.trim() }));
    }
    
    req.session.flash = { success: req.t('admin:flash.groups.updated') };
    res.redirect(`/admin/competitions/${req.params.id}/groups`);
};

// Rounds
exports.getRounds = async (req, res) => {
    const competition = getCompetitionById(req.params.cid);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const group = getGroupById(req.params.gid);
    if (!group) 
        return renderNotFound(res, req.t('errors:notFound.group'));
    const rounds = getRoundsByGroup(req.params.gid);
    res.render('admin/rounds', { competition, group, rounds });
};

exports.addRound = async (req, res) => {
    const { name, round_order, scoring_mode } = req.body;
    const competition = getCompetitionById(req.params.cid);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.generic'));
    const group = getGroupById(req.params.gid);
    if (!group) 
        return renderNotFound(res, req.t('errors:notFound.generic'));

    const roundsUrl = `/admin/competitions/${req.params.cid}/groups/${req.params.gid}/rounds`;
    if (isGroupStructureLocked(group.id)) {
        req.session.flash = { error: req.t('admin:startingGroups.errors.locked') };
        return res.redirect(roundsUrl);
    }

    const renderWithError = (error) => {
        const rounds = getRoundsByGroup(req.params.gid);
        return res.status(400).render('admin/rounds', { competition, group, rounds, error });
    };
    if (!name || !name.trim())
        return renderWithError(req.t('admin:rounds.errors.nameRequired'));
    if (round_order !== undefined && round_order !== '' && (isNaN(round_order) || Number(round_order) < 0))
        return renderWithError(req.t('admin:rounds.errors.orderInvalid'));
    const validScoringMode = ['sum', 'best_attempt'].includes(scoring_mode) ? scoring_mode : 'sum';
    addRoundDB(req.params.gid, name, round_order, validScoringMode);
    req.session.flash = { success: req.t('admin:flash.rounds.added', { name }) };
    res.redirect(`/admin/competitions/${req.params.cid}/groups/${req.params.gid}/rounds`);
};

exports.deleteRound = async (req, res) => {
    const round = getRoundById(req.params.rid);
    if (round && isGroupStructureLocked(round.group_id)) {
        req.session.flash = { error: req.t('admin:startingGroups.errors.locked') };
        return res.redirect(`/admin/competitions/${req.params.cid}/groups/${req.params.gid}/rounds`);
    }
    deleteRoundDB(req.params.rid, req.params.gid);
    req.session.flash = { success: req.t('admin:flash.rounds.deleted') };
    res.redirect(`/admin/competitions/${req.params.cid}/groups/${req.params.gid}/rounds`);
};

// Entries
exports.getEntries = async (req, res) => {
    const { cid, gid, rid } = req.params;

    const competition = getCompetitionById(cid);
    if (!competition) 
        return renderNotFound(res, req.t('errors:notFound.competition'));
    const group = getGroupById(gid);
    if (!group) 
        return renderNotFound(res, req.t('errors:notFound.group'));

    const round = getRoundByIdWithCompGroupInfo(rid, gid);
    if (!round) 
        return renderNotFound(res, req.t('errors:notFound.round'));

    const entries = getEntriesWithAttemptsInfo(rid);

    let available = getAvailableSportsmen(round.competition_id, round.group_id, rid);

    const prevRound = getPreviousRoundInfo(round.group_id, round.round_order);

    if (prevRound) {
        available = orderAvailableByPreviousRound(competition, prevRound, available)
    }

    const attemptNames = getAttemptNames(round, req.t);

    res.render('admin/entries', { round, entries, available, prevRound: prevRound || null, attemptNames, maxAttemptNameLength: MAX_ATTEMPT_NAME_LENGTH });
};

// a round in a starting group runs paired with the others, so a late athlete gets the attempts right away
const fillAttemptsInGroupedRound = (rid) => {
    const round = getRoundById(rid);
    if (round && isGroupStructureLocked(round.group_id)) fillMissingAttempts(rid);
};

exports.addEntry = async (req, res) => {
    const { sportsman_id, start_order } = req.body;
    try {
        addEntryDB(req.params.rid, sportsman_id, start_order);
        fillAttemptsInGroupedRound(req.params.rid);
        req.session.flash = { success: req.t('admin:flash.entries.added') };
    } catch {
        req.session.flash = { error: req.t('admin:entries.errors.alreadyInRound') };
    }
    res.redirect(`/admin/competitions/${req.params.cid}/groups/${req.params.gid}/rounds/${req.params.rid}/entries`);
};

exports.addAllEntries = async (req, res) => {
    const { cid, gid, rid } = req.params;
    const round = getRoundById(rid);
    if (!round)
        return renderNotFound(res, req.t('errors:notFound.round'));

    const available = getAvailableSportsmen(round.competition_id, round.group_id, rid);

    const maxOrder = getEntryMaxOrder(rid);

    addAllEntriesDB(available, rid, maxOrder);
    fillAttemptsInGroupedRound(rid);
    req.session.flash = { success: req.t('admin:flash.entries.addedAll', { count: available.length }) };
    res.redirect(`/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`);
};

exports.randomizeEntries = async (req, res) => {
    const { cid, gid, rid } = req.params;
    const round = getRoundById(rid);
    if (!round)
        return renderNotFound(res, req.t('errors:notFound.round'));

    randomizeEntryOrder(rid);

    req.session.flash = { success: req.t('admin:flash.entries.randomized') };
    res.redirect(`/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`);
};

exports.removeEntry = async (req, res) => {
    deleteEntryDB(req.params.eid, req.params.rid);
    req.session.flash = { success: req.t('admin:flash.entries.removed') };
    res.redirect(`/admin/competitions/${req.params.cid}/groups/${req.params.gid}/rounds/${req.params.rid}/entries`);
};

exports.addAttempts = async (req, res) => {
    const { cid, gid, rid } = req.params;
    const round = getRoundById(rid);
    // the default attempt names depend on the attempt count, so it stays fixed once the round has started
    if (round && round.status !== 'not_started') {
        req.session.flash = { error: req.t('admin:flash.entries.attemptsLocked') };
        return res.redirect(`/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`);
    }
    // a grouped round keeps its attempt count, because it is paired with the other groups by it
    if (round && isGroupStructureLocked(round.group_id) && normalizeAttemptCount(req.body.attempt_count) !== getRoundAttemptCount(rid)) {
        req.session.flash = { error: req.t('admin:startingGroups.errors.locked') };
        return res.redirect(`/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`);
    }
    const count = createAttempts(rid, req.body.attempt_count);
    req.session.flash = { success: req.t('admin:flash.entries.attemptsCreated', { count }) };
    res.redirect(`/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`);
};

exports.saveAttemptNames = async (req, res) => {
    const { cid, gid, rid } = req.params;
    const round = getRoundByIdWithCompGroupInfo(rid, gid);
    if (!round || String(round.competition_id) !== String(cid))
        return renderNotFound(res, req.t('errors:notFound.round'));

    const redirectUrl = `/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`;
    if (round.status !== 'not_started') {
        req.session.flash = { error: req.t('admin:flash.entries.attemptsLocked') };
        return res.redirect(redirectUrl);
    }

    const result = saveAttemptNames(round, req.body);
    if (result.error === 'tooLong') req.session.flash = { error: req.t('admin:flash.entries.attemptNameTooLong', { max: MAX_ATTEMPT_NAME_LENGTH }) };
    else if (result.error) req.session.flash = { error: req.t('admin:flash.entries.attemptNamesNoAttempts') };
    else req.session.flash = { success: req.t('admin:flash.entries.attemptNamesSaved') };
    res.redirect(`/admin/competitions/${cid}/groups/${gid}/rounds/${rid}/entries`);
};
