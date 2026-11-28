import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp, loginAdmin, seedCompetitionData, db } from '../helpers/createApp.js';

const app = createApp();
let agent;
let data;

beforeAll(async () => {
  agent = await loginAdmin(app);
  data = seedCompetitionData();
});

describe('GET /admin/competitions/:id/groups', () => {
  it('returns 403 when unauthenticated', async () => {
    const res = await request(app).get(`/admin/competitions/${data.competitionId}/groups`);
    expect(res.status).toBe(403);
  });

  it('returns 200 and renders the groups management page', async () => {
    const res = await agent.get(`/admin/competitions/${data.competitionId}/groups`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Groups');
  });

  it('shows existing groups on the page', async () => {
    const res = await agent.get(`/admin/competitions/${data.competitionId}/groups`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Test Group A');
  });

  it('returns 404 for non-existent competition', async () => {
    const res = await agent.get(`/admin/competitions/99999/groups`);
    expect(res.status).toBe(404);
    expect(res.text).toContain('Competition not found');
  });
});

describe('POST /admin/competitions/:id/groups', () => {
  it('returns 403 when unauthenticated', async () => {
    const res = await request(app).post(`/admin/competitions/${data.competitionId}/groups`).type('form').send({ name: 'Group B', abbreviation: 'GB' });
    expect(res.status).toBe(403);
  });

  it('creates a new group and redirects', async () => {
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups`).type('form').send({ name: 'Group B', abbreviation: 'GB' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/admin/competitions/${data.competitionId}/groups`);

    const listRes = await agent.get(`/admin/competitions/${data.competitionId}/groups`);
    expect(listRes.text).toContain('Group B');
  });

  it('shows a slash in the group name unescaped in the created notification', async () => {
    await agent.post(`/admin/competitions/${data.competitionId}/groups`).type('form').send({ name: 'Boys U12/U14', abbreviation: 'BS' });
    const listRes = await agent.get(`/admin/competitions/${data.competitionId}/groups`);
    expect(listRes.text).toContain('Group &#34;Boys U12/U14&#34; created.');
    expect(listRes.text).not.toContain('&#x2F;');
  });

  it('returns 400 when name is empty', async () => {
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups`).type('form').send({ name: '', abbreviation: 'GB' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('Group name is required.');
  });

  it('returns 400 when abbreviation is empty', async () => {
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups`).type('form').send({ name: 'Group C', abbreviation: '' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('Group abbreviation is required.');
  });

  it('returns 422 when abbreviation is already used in this competition', async () => {
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups`).type('form').send({ name: 'Group Duplicate', abbreviation: 'GB' });
    expect(res.status).toBe(422);
    expect(res.text).toContain('already used by another group');
  });

  it('returns 404 for non-existent competition', async () => {
    const res = await agent.post(`/admin/competitions/99999/groups`).type('form').send({ name: 'Group X', abbreviation: 'GX' });
    expect(res.status).toBe(404);
    expect(res.text).toContain('Competition not found');
  });
});

describe('GET /admin/competitions/:id/groups/:gid/edit', () => {
  it('returns 403 when unauthenticated', async () => {
    const res = await request(app).get(`/admin/competitions/${data.competitionId}/groups/${data.groupId}/edit`);
    expect(res.status).toBe(403);
  });

  it('returns 200 for an existing group', async () => {
    const res = await agent.get(`/admin/competitions/${data.competitionId}/groups/${data.groupId}/edit`);
    expect(res.status).toBe(200);
  });

  it('returns 404 for non-existent competition', async () => {
    const res = await agent.get(`/admin/competitions/99999/groups/${data.groupId}/edit`);
    expect(res.status).toBe(404);
  });

  it('returns 404 for non-existent group', async () => {
    const res = await agent.get(`/admin/competitions/${data.competitionId}/groups/99999/edit`);
    expect(res.status).toBe(404);
    expect(res.text).toContain('Group not found');
  });

  it('returns 404 for a group of another competition', async () => {
    const other = seedCompetitionData();
    const res = await agent.get(`/admin/competitions/${data.competitionId}/groups/${other.groupId}/edit`);
    expect(res.status).toBe(404);
  });
});

describe('POST /admin/competitions/:id/groups/:gid', () => {
  const createGroup = (name, abbreviation) => {
    const id = db.prepare('INSERT INTO groups (name, competition_id, abbreviation) VALUES (?, ?, ?)').run(name, data.competitionId, abbreviation).lastInsertRowid;
    return { id, url: `/admin/competitions/${data.competitionId}/groups/${id}` };
  };
  const readGroup = (id) => db.prepare('SELECT name, abbreviation FROM groups WHERE id=?').get(id);

  it('returns 403 when unauthenticated', async () => {
    const res = await request(app).post(`/admin/competitions/${data.competitionId}/groups/${data.groupId}`).type('form').send({ name: 'X', abbreviation: 'X' });
    expect(res.status).toBe(403);
  });

  it('updates name and abbreviation and redirects to the groups list', async () => {
    const group = createGroup('Old Name', 'OLD');
    const res = await agent.post(group.url).type('form').send({ name: 'New Name', abbreviation: 'NEW' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/admin/competitions/${data.competitionId}/groups`);
    expect(readGroup(group.id)).toEqual({ name: 'New Name', abbreviation: 'NEW' });
  });

  it('trims whitespace from name and abbreviation', async () => {
    const group = createGroup('Trim Me', 'TRM');
    await agent.post(group.url).type('form').send({ name: '  Trimmed  ', abbreviation: '  TR2  ' });
    expect(readGroup(group.id)).toEqual({ name: 'Trimmed', abbreviation: 'TR2' });
  });

  it('allows saving a group with its own unchanged abbreviation', async () => {
    const group = createGroup('Same Abbr', 'SAB');
    const res = await agent.post(group.url).type('form').send({ name: 'Renamed Only', abbreviation: 'SAB' });
    expect(res.status).toBe(302);
    expect(readGroup(group.id)).toEqual({ name: 'Renamed Only', abbreviation: 'SAB' });
  });

  it('returns 400 and keeps the group when name is empty', async () => {
    const group = createGroup('Keep Name', 'KN');
    const res = await agent.post(group.url).type('form').send({ name: '', abbreviation: 'KN2' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('Group name is required.');
    expect(readGroup(group.id)).toEqual({ name: 'Keep Name', abbreviation: 'KN' });
  });

  it('returns 400 when name is only whitespace', async () => {
    const group = createGroup('Blank Name', 'BN');
    const res = await agent.post(group.url).type('form').send({ name: '   ', abbreviation: 'BN' });
    expect(res.status).toBe(400);
    expect(readGroup(group.id).name).toBe('Blank Name');
  });

  it('returns 400 and keeps the group when abbreviation is empty', async () => {
    const group = createGroup('Keep Abbr', 'KA');
    const res = await agent.post(group.url).type('form').send({ name: 'Keep Abbr', abbreviation: '' });
    expect(res.status).toBe(400);
    expect(res.text).toContain('Group abbreviation is required.');
    expect(readGroup(group.id).abbreviation).toBe('KA');
  });

  it('returns 422 and keeps the group when the abbreviation belongs to another group', async () => {
    createGroup('Taken', 'TKN');
    const group = createGroup('Wants Taken', 'WTK');
    const res = await agent.post(group.url).type('form').send({ name: 'Wants Taken', abbreviation: 'TKN' });
    expect(res.status).toBe(422);
    expect(res.text).toContain('already used by another group');
    expect(readGroup(group.id).abbreviation).toBe('WTK');
  });

  it('allows an abbreviation that another competition already uses', async () => {
    const other = seedCompetitionData();
    const group = createGroup('Shares Abbr', 'SHR');
    db.prepare('UPDATE groups SET abbreviation=? WHERE id=?').run('SHARED', other.groupId);
    const res = await agent.post(group.url).type('form').send({ name: 'Shares Abbr', abbreviation: 'SHARED' });
    expect(res.status).toBe(302);
    expect(readGroup(group.id).abbreviation).toBe('SHARED');
  });

  it('returns 404 for non-existent competition', async () => {
    const res = await agent.post(`/admin/competitions/99999/groups/${data.groupId}`).type('form').send({ name: 'X', abbreviation: 'X' });
    expect(res.status).toBe(404);
  });

  it('returns 404 for non-existent group', async () => {
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups/99999`).type('form').send({ name: 'X', abbreviation: 'X' });
    expect(res.status).toBe(404);
    expect(res.text).toContain('Group not found');
  });

  it('returns 404 and leaves a group of another competition untouched', async () => {
    const other = seedCompetitionData();
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups/${other.groupId}`).type('form').send({ name: 'Hijacked', abbreviation: 'HJ' });
    expect(res.status).toBe(404);
    expect(readGroup(other.groupId).name).toBe('Test Group A');
  });
});

describe('POST /admin/competitions/:id/groups/:gid/delete', () => {
  it('returns 403 when unauthenticated', async () => {
    const res = await request(app).post(`/admin/competitions/${data.competitionId}/groups/${data.groupId}/delete`);
    expect(res.status).toBe(403);
  });

  it('deletes a group and redirects', async () => {
    const res = await agent.post(`/admin/competitions/${data.competitionId}/groups/${data.groupId}/delete`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(`/admin/competitions/${data.competitionId}/groups`);

    const listRes = await agent.get(`/admin/competitions/${data.competitionId}/groups`);
    expect(listRes.text).not.toContain('Test Group A');
  });
});
