const db = require('../../db/database');


exports.getGroupsByCompetition = (competitionId) => {
    return db.prepare('SELECT * FROM groups WHERE competition_id=? ORDER BY name').all(competitionId);
};

exports.getGroupById = (groupId) => {
    return db.prepare('SELECT * FROM groups WHERE id=?').get(groupId);
};

exports.getGroupByCompetitionAbbreviation = (competitionId, abbreviation) => {
    return db.prepare('SELECT id FROM groups WHERE competition_id=? AND abbreviation=?').get(competitionId, abbreviation);
};

exports.getGroupsRoundCount = (competitionId) => {
    return db.prepare(`
        SELECT g.*, COUNT(r.id) AS round_count, sg.name AS starting_group_name
        FROM groups g
        LEFT JOIN rounds r ON r.group_id = g.id
        LEFT JOIN starting_groups sg ON sg.id = g.starting_group_id
        WHERE g.competition_id = ?
        GROUP BY g.id
        ORDER BY g.name
    `).all(competitionId);
};

exports.addGroupDB = (name, abbreviation, competitionId) => {
    return db.prepare('INSERT INTO groups (name, abbreviation, competition_id) VALUES (?, ?, ?)').run(name.trim(), abbreviation.trim(), competitionId);
};

exports.addGroupIgnoreDB = (name, abbreviation, competitionId) => {
    db.prepare('INSERT OR IGNORE INTO groups (name, abbreviation, competition_id) VALUES (?, ?, ?)')
        .run(name.trim(), abbreviation.trim(), competitionId);
    return db.prepare('SELECT id FROM groups WHERE name=? AND competition_id=?').get(name.trim(), competitionId).id;
};

exports.deleteGroupDB = (groupId, competitionId) => {
    db.prepare('DELETE FROM groups WHERE id=? AND competition_id=?').run(groupId, competitionId);
}

exports.deleteAllGroupsDB = () => {
    db.prepare('DELETE FROM groups').run();
};

exports.updateGroupDB = (competitionId, groupId, name, abbreviation) => {
    return db.prepare('UPDATE groups SET name=?, abbreviation=? WHERE id=? AND competition_id=?').run(name.trim(), abbreviation.trim(), groupId, competitionId);
};
