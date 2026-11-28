const { test, expect } = require('@playwright/test');

let seed;

async function loginAsAdmin(page) {
  await page.goto('/login');
  await page.locator('input[name=email]').fill('admin@test.com');
  await page.locator('input[name=password]').fill('admin123');
  await page.locator('button[type=submit]').click();
  await page.waitForURL('/admin');
}

// every test edits its own group, so the order of the tests does not matter
async function addGroup(page, name, abbreviation) {
  await page.goto(`/admin/competitions/${seed.competitionId}/groups`);
  await page.locator('input[name=name]').fill(name);
  await page.locator('input[name=abbreviation]').fill(abbreviation);
  await page.locator('button[type=submit]').click();
  await page.getByRole('row').filter({ hasText: name }).getByRole('link', { name: 'Edit' }).click();
}

test('returns 403 when not logged in', async ({ request }) => {
  const res = await request.get('/admin/competitions/1/groups/1/edit');
  expect(res.status()).toBe(403);
});

test.describe('when logged in as admin', () => {
  test.beforeAll(async ({ request }) => {
    const res = await request.post('/test/seed');
    seed = await res.json();
  });

  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto(`/admin/competitions/${seed.competitionId}/groups/${seed.groupId}/edit`);
  });

  // Page structure

  test('shows the "Edit Group" heading', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Edit Group' })).toBeVisible();
  });

  test('prefills name and abbreviation with the current values', async ({ page }) => {
    await expect(page.locator('input[name=name]')).toHaveValue('Group A');
    await expect(page.locator('input[name=abbreviation]')).toHaveValue('GA');
  });

  test('has "Save" and "Cancel" buttons', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cancel' })).toBeVisible();
  });

  test('breadcrumb links back to the groups of the competition', async ({ page }) => {
    await page.locator('.breadcrumb').getByRole('link', { name: 'Spring Cup' }).click();
    await page.waitForURL(`/admin/competitions/${seed.competitionId}/groups`);
  });

  // Functionality

  test('"Cancel" returns to the groups list without changes', async ({ page }) => {
    await page.locator('input[name=name]').fill('Never Saved');
    await page.getByRole('link', { name: 'Cancel' }).click();
    await page.waitForURL(`/admin/competitions/${seed.competitionId}/groups`);
    await expect(page.getByRole('cell', { name: 'Group A' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Never Saved' })).toHaveCount(0);
  });

  test('saving a new name and abbreviation updates the list and shows a notification', async ({ page }) => {
    await addGroup(page, 'Rename Me', 'RM');
    await page.locator('input[name=name]').fill('Renamed');
    await page.locator('input[name=abbreviation]').fill('RN');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForURL(`/admin/competitions/${seed.competitionId}/groups`);
    await expect(page.getByText('Group updated.')).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: 'Renamed' });
    await expect(row).toContainText('RN');
    await expect(page.getByRole('cell', { name: 'Rename Me' })).toHaveCount(0);
  });

  test('a duplicate abbreviation shows a validation error', async ({ page }) => {
    await addGroup(page, 'Dup Group', 'DG');
    await page.locator('input[name=abbreviation]').fill('GA');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.alert.alert-danger')).toContainText('already used by another group');
  });

  test('a validation error keeps the typed values and the form still saves', async ({ page }) => {
    await addGroup(page, 'Keep Typed', 'KT');
    await page.locator('input[name=name]').fill('Typed Name');
    await page.locator('input[name=abbreviation]').fill('GA');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.alert.alert-danger')).toBeVisible();
    await expect(page.locator('input[name=name]')).toHaveValue('Typed Name');
    await expect(page.locator('input[name=abbreviation]')).toHaveValue('GA');
    await page.locator('input[name=abbreviation]').fill('KT2');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForURL(`/admin/competitions/${seed.competitionId}/groups`);
    await expect(page.getByRole('row').filter({ hasText: 'Typed Name' })).toContainText('KT2');
  });

  test('an empty name shows a validation error', async ({ page }) => {
    await addGroup(page, 'Empty Name', 'EN');
    await page.locator('.card form').evaluate(f => f.setAttribute('novalidate', ''));
    await page.locator('input[name=name]').fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.alert.alert-danger')).toContainText('Group name is required.');
  });
});
