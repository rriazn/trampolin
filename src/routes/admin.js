'use strict';
const router = require('express').Router();
const { requireAdmin } = require('../middleware/auth');
const adminController = require('../controllers/admin.controller');
const documentsController = require('../controllers/documents.controller');
const startingGroupsController = require('../controllers/starting-groups.controller');
const { receiveUpload } = require('../middleware/upload');

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const importFile = (redirectTo) => receiveUpload('file', MAX_IMPORT_BYTES, {
    redirectTo, tooLargeKey: 'admin:users.errors.tooLarge', failedKey: 'admin:users.errors.uploadFailed',
});

router.use(requireAdmin);

// Dashboard
router.get('/', adminController.getDashboard);

// Users

router.get('/users', adminController.getUsers);

router.get('/users/export', adminController.exportUsers);

router.get('/users/new', adminController.getNewUserForm);

router.post('/users', adminController.addUser);

router.get('/users/:id/edit', adminController.getEditUserForm);

router.post('/users/upload', importFile(() => '/admin/users'), adminController.uploadUsers);

router.post('/users/:id/delete', adminController.deleteUser);

router.post('/users/:id', adminController.updateUser);


// Competitions

router.get('/competitions', adminController.getCompetitions);

router.get('/competitions/new', adminController.getNewCompetitionForm);

router.post('/competitions', adminController.addCompetition);

router.get('/competitions/:id/edit', adminController.getEditCompetitionForm);

router.post('/competitions/:id', adminController.updateCompetition);

router.post('/competitions/:id/status', adminController.updateCompetitionStatus);

router.post('/competitions/:id/delete', adminController.deleteCompetition);


// Documents

router.get('/competitions/:id/documents', documentsController.getDocuments);

router.post('/competitions/:id/documents/results', documentsController.receiveTemplate, documentsController.downloadResults);

router.post('/competitions/:id/documents/results/preview', documentsController.receiveTemplate, documentsController.previewResultsTemplate);

router.get('/competitions/:id/documents/results/template', documentsController.downloadResultsTemplate);

router.get('/competitions/:id/groups/:gid/rounds/:rid/documents/starting-list', documentsController.downloadRoundStartingList);

router.post('/competitions/:id/documents/starting-lists', documentsController.receiveTemplate, documentsController.downloadAllStartingLists);

router.post('/competitions/:id/documents/starting-lists/preview', documentsController.receiveTemplate, documentsController.previewStartingListsTemplate);

router.get('/competitions/:id/documents/starting-lists/template', documentsController.downloadStartingListsTemplate);

router.post('/competitions/:id/groups/:gid/documents/certificates', documentsController.receiveCertificateTemplate, documentsController.downloadGroupCertificates);

router.post('/competitions/:id/documents/certificates', documentsController.receiveCertificateTemplate, documentsController.downloadAllCertificates);

router.post('/competitions/:id/documents/certificates/preview', documentsController.receiveCertificateTemplate, documentsController.previewCertificates);

router.get('/competitions/:id/documents/certificates/template', documentsController.downloadCertificatesTemplate);


// Starting groups

router.get('/competitions/:id/starting-groups', startingGroupsController.getStartingGroups);

router.post('/competitions/:id/starting-groups', startingGroupsController.addStartingGroup);

router.post('/competitions/:id/starting-groups/:sgid/delete', startingGroupsController.deleteStartingGroup);

router.post('/competitions/:id/starting-groups/:sgid/groups', startingGroupsController.addGroup);

router.post('/competitions/:id/starting-groups/:sgid/groups/:gid/delete', startingGroupsController.removeGroup);

router.post('/competitions/:id/starting-groups/:sgid/groups/:gid/move', startingGroupsController.moveGroup);


// Judges

router.get('/competitions/:id/judges', adminController.getJudges);

router.post('/competitions/:id/judges', adminController.addJudge);

router.post('/competitions/:id/judges/:assignmentId/delete', adminController.removeJudge);


// Sportsmen

router.get('/competitions/:id/sportsmen', adminController.getSportsmen);

router.get('/competitions/:id/sportsmen/export', adminController.exportSportsmen);

router.get('/competitions/:id/sportsmen/new', adminController.getNewSportsmanForm);

router.post('/competitions/:id/sportsmen', adminController.addSportsman);

router.get('/competitions/:id/sportsmen/:sid/edit', adminController.getEditSportsmanForm);

router.post('/competitions/:id/sportsmen/:sid/delete', adminController.deleteSportsman);

router.post('/competitions/:id/sportsmen/upload', importFile(req => `/admin/competitions/${req.params.id}/sportsmen`), adminController.uploadSportsmen);

router.post('/competitions/:id/sportsmen/:sid', adminController.updateSportsman);

// Groups

router.get('/competitions/:id/groups', adminController.getGroups);

router.post('/competitions/:id/groups', adminController.addGroup);

router.post('/competitions/:id/groups/:gid/delete', adminController.deleteGroup);

router.get('/competitions/:id/groups/:gid/edit', adminController.getEditGroupForm);

router.post('/competitions/:id/groups/:gid', adminController.updateGroup);

// Rounds

router.get('/competitions/:cid/groups/:gid/rounds', adminController.getRounds);

router.post('/competitions/:cid/groups/:gid/rounds', adminController.addRound);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/delete', adminController.deleteRound);

// Entries

router.get('/competitions/:cid/groups/:gid/rounds/:rid/entries', adminController.getEntries);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/entries', adminController.addEntry);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/entries/add-all', adminController.addAllEntries);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/entries/randomize', adminController.randomizeEntries);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/entries/:eid/delete', adminController.removeEntry);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/attempts/bulk', adminController.addAttempts);

router.post('/competitions/:cid/groups/:gid/rounds/:rid/attempts/names', adminController.saveAttemptNames);

module.exports = router;
