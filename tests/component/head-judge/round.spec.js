const { test, expect } = require('@playwright/test');
const { acceptConfirm, cancelConfirm } = require('../../helpers/confirm-modal');

async function loginAsHeadJudge(page) {
  await page.goto('/login');
  await page.locator('input[name=email]').fill('hjhead@test.com');
  await page.locator('input[name=password]').fill('hj123');
  await page.locator('button[type=submit]').click();
  await page.waitForURL('/head-judge');
}

test('returns 403 when not logged in', async ({ request }) => {
  const res = await request.get('/head-judge/competitions/1/groups/1/rounds/1');
  expect(res.status()).toBe(403);
});

test.describe('not started state', () => {
  let seed;

  test.beforeAll(async ({ request }) => {
    const res = await request.post('/test/seed/head-judge');
    seed = await res.json();
  });

  test.beforeEach(async ({ page }) => {
    await loginAsHeadJudge(page);
    await page.goto(`/head-judge/competitions/${seed.competitionId}/groups/${seed.groupId}/rounds/${seed.roundId}`);
  });

  test('shows the round name as the heading', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Finals' })).toBeVisible();
  });

  test('shows the panel readiness banner with every group fully assigned', async ({ page }) => {
    await expect(page.getByText('Panel readiness')).toBeVisible();
    await expect(page.getByText('4 of 4 assigned')).toBeVisible();
    await expect(page.getByText('1 of 1 assigned')).toHaveCount(2); // difficulty + head_judge
  });

  test('shows a "Start Round" button with no unstaffed warning', async ({ page }) => {
    await expect(page.getByRole('button', { name: /Start Round/ })).toBeVisible();
    await expect(page.getByText(/isn't fully staffed/)).not.toBeVisible();
  });
});

// each test re-seeds and starts its own round, since "Start Round" only works once per round
test.describe('starting the round', () => {
  test.beforeEach(async ({ page, request }) => {
    const res = await request.post('/test/seed/head-judge');
    const seed = await res.json();
    page.seed = seed;
    await loginAsHeadJudge(page);
    await page.goto(`/head-judge/competitions/${seed.competitionId}/groups/${seed.groupId}/rounds/${seed.roundId}`);
    await page.getByRole('button', { name: /Start Round/ }).click();
  });

  test('reveals the current athlete and judging checklist', async ({ page }) => {
    await expect(page.locator('.alert-success')).toContainText('Round started.');
    await expect(page.getByText('Leon Weber').first()).toBeVisible();
    await expect(page.getByText('1 · Voluntary routine', { exact: true })).toBeVisible();
    await expect(page.getByText('Judging checklist')).toBeVisible();
  });

  test('shows a custom attempt name instead of the default', async ({ page }) => {
    await page.request.post('/test/attempt-name', { form: { roundId: page.seed.roundId, number: 1, name: 'Warm-up & Co' } });
    await page.reload();
    await expect(page.getByText('1 · Warm-up & Co', { exact: true })).toBeVisible();
    await expect(page.getByText('1 · Voluntary routine', { exact: true })).toHaveCount(0);
  });

  test('the checklist lists every assigned judge by name', async ({ page }) => {
    await expect(page.getByText('Exec Judge 1')).toBeVisible();
    await expect(page.getByText('Exec Judge 2')).toBeVisible();
    await expect(page.getByText('Exec Judge 3')).toBeVisible();
    await expect(page.getByText('Exec Judge 4')).toBeVisible();
    await expect(page.getByText('Diff Judge')).toBeVisible();
  });

  test('shows the head judge\'s own inline penalty form', async ({ page }) => {
    await expect(page.getByText('Your head judge penalty')).toBeVisible();
  });

  test('shows the trick count control and Back/Next/Skip/Complete buttons', async ({ page }) => {
    await expect(page.getByText('Trick count')).toBeVisible();
    await expect(page.getByRole('button', { name: /Back/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Next/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Skip Athlete/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Complete Round/ })).toBeVisible();
  });
});

test.describe('scoring and advancing', () => {
  test.beforeEach(async ({ page, request }) => {
    const res = await request.post('/test/seed/head-judge');
    const seed = await res.json();
    page.seed = seed;
    await loginAsHeadJudge(page);
    await page.goto(`/head-judge/competitions/${seed.competitionId}/groups/${seed.groupId}/rounds/${seed.roundId}`);
    await page.getByRole('button', { name: /Start Round/ }).click();
  });

  test('"Next" is blocked with a flash error while judges have not submitted', async ({ page }) => {
    await page.getByRole('button', { name: /Next/ }).click();
    await expect(page.locator('.alert-danger')).toContainText('Not every judge has submitted');
    await expect(page.getByText('Leon Weber').first()).toBeVisible();
  });

  test('the penalty input is reachable by its heading and shows its range', async ({ page }) => {
    const input = page.getByRole('spinbutton', { name: 'Your head judge penalty' });
    await expect(input).toBeVisible();
    await expect(input).toHaveAttribute('placeholder', /–/);
  });

  test('the penalty input starts at 0 before a penalty is saved', async ({ page }) => {
    await expect(page.getByRole('spinbutton', { name: 'Your head judge penalty' })).toHaveValue('0');
  });

  test('submitting the head judge penalty saves it and shows a flash message', async ({ page }) => {
    const input = page.locator('.card:has-text("Your head judge penalty") input[name=score]');
    await input.fill('2');
    await page.locator('.card:has-text("Your head judge penalty") button').click();
    await expect(page.locator('.alert-success')).toContainText('Head judge penalty 0.2 saved.');
    await expect(input).toHaveValue('2');
  });

  test('"Skip Athlete" shows a confirm dialog and advances to the next athlete', async ({ page }) => {
    await page.getByRole('button', { name: /Skip Athlete/ }).click();
    await acceptConfirm(page);
    await expect(page.locator('.alert-success')).toContainText('skipped');
    await expect(page.getByText('Noah Becker').first()).toBeVisible();
  });

  test('"Back" is blocked with a flash error while on the first attempt', async ({ page }) => {
    await page.getByRole('button', { name: /Back/ }).click();
    await expect(page.locator('.alert-danger')).toContainText('Already at the first attempt');
  });

  test('lowering the trick count to 0 saves and updates the input', async ({ page }) => {
    await page.locator('input[name=element_count]').fill('0');
    await page.locator('.card:has-text("Trick count") button').click();
    await expect(page.locator('.alert-success')).toContainText('Trick count set to 0.');
    await expect(page.locator('input[name=element_count]')).toHaveValue('0');
  });
});

test.describe('completed state', () => {
  test.beforeEach(async ({ page, request }) => {
    const res = await request.post('/test/seed/head-judge');
    const seed = await res.json();
    page.seed = seed;
    await loginAsHeadJudge(page);
    await page.goto(`/head-judge/competitions/${seed.competitionId}/groups/${seed.groupId}/rounds/${seed.roundId}`);
    await page.getByRole('button', { name: /Start Round/ }).click();
  });

  test('"Complete Round" shows a confirm dialog and force-completes the round', async ({ page }) => {
    await page.getByRole('button', { name: /Complete Round/ }).click();
    await acceptConfirm(page);
    await expect(page.getByText('Round completed')).toBeVisible();
    await expect(page.getByRole('link', { name: /View Leaderboard/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Back to Last Attempt/ })).toBeVisible();
  });
});

test.describe('in progress layout', () => {
  test.beforeEach(async ({ page, request }) => {
    const res = await request.post('/test/seed/head-judge');
    const seed = await res.json();
    await loginAsHeadJudge(page);
    await page.goto(`/head-judge/competitions/${seed.competitionId}/groups/${seed.groupId}/rounds/${seed.roundId}`);
    await page.getByRole('button', { name: /Start Round/ }).click();
  });

  test('does not reload the page with a meta refresh', async ({ page }) => {
    await expect(page.locator('meta[http-equiv="refresh"]')).toHaveCount(0);
  });

  test('a half-typed trick count survives a poll', async ({ page }) => {
    await page.clock.install();
    await page.reload();
    const input = page.locator('input[name=element_count]');
    await input.fill('7');
    await page.getByRole('heading', { name: 'Trick count' }).click();
    await page.clock.fastForward(10500);
    await expect(input).toHaveValue('7');
  });

  test('"Complete Round" sits apart from the navigation buttons', async ({ page }) => {
    const complete = page.getByRole('button', { name: /Complete Round/ });
    await expect(page.locator('.border-top').filter({ has: complete })).toHaveCount(1);
    await expect(page.locator('.border-top').filter({ has: page.getByRole('button', { name: /Next/ }) })).toHaveCount(0);
  });

  test('cancelling the confirm modal does not complete the round', async ({ page }) => {
    await page.getByRole('button', { name: /Complete Round/ }).click();
    await cancelConfirm(page);
    await expect(page.getByRole('button', { name: /Complete Round/ })).toBeVisible();
    await expect(page.getByText('Round completed')).toHaveCount(0);
  });
});

test.describe('run progress and athlete sidebar', () => {
  test.beforeEach(async ({ page, request }) => {
    const seed = await (await request.post('/test/seed/head-judge')).json();
    await loginAsHeadJudge(page);
    await page.goto(`/head-judge/competitions/${seed.competitionId}/groups/${seed.groupId}/rounds/${seed.roundId}`);
    await page.getByRole('button', { name: /Start Round/ }).click();
  });

  test('the progress bar shows the routine and attempt and follows the run', async ({ page }) => {
    const bar = page.getByTestId('run-progress');
    await expect(bar).toContainText('Routine 1 of 2');
    await expect(bar).toContainText('Attempt 1 of 1');
    await expect(bar.getByRole('progressbar', { name: 'Run progress' })).toHaveAttribute('aria-valuenow', '1');
    await expect(bar.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '2');

    // skipping advances without needing judge scores
    await page.getByRole('button', { name: /Skip Athlete/ }).click();
    await acceptConfirm(page);
    await expect(bar).toContainText('Routine 2 of 2');
    await expect(bar.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
  });

  test('the sidebar lists the athletes of the current attempt and marks the current one', async ({ page }) => {
    const sidebar = page.locator('#run-sidebar');
    await expect(sidebar.getByRole('heading', { name: /Attempt 1/ })).toBeVisible();
    await expect(sidebar.getByRole('listitem')).toHaveCount(2);
    await expect(sidebar.locator('[aria-current=true]')).toContainText('Leon Weber');
    await expect(sidebar.getByRole('listitem').nth(1)).toContainText('Noah Becker');
    await expect(sidebar.getByRole('listitem').nth(1)).not.toHaveAttribute('aria-current', 'true');
  });

  test('a skipped athlete is marked as skipped in the sidebar', async ({ page }) => {
    await page.getByRole('button', { name: /Skip Athlete/ }).click();
    await acceptConfirm(page);
    const sidebar = page.locator('#run-sidebar');
    await expect(sidebar.getByRole('listitem').first()).toContainText('Skipped');
    await expect(sidebar.locator('[aria-current=true]')).toContainText('Noah Becker');
  });

  test('the sidebar sits left of the content', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const side = await page.locator('#run-sidebar').boundingBox();
    const main = await page.locator('.run-main').boundingBox();
    expect(side.x + side.width).toBeLessThanOrEqual(main.x);
  });

  test('hiding the sidebar is remembered after a reload', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const toggle = page.getByRole('button', { name: 'Hide athletes' });
    await expect(page.locator('#run-sidebar')).toBeVisible();
    await expect(page.locator('[data-run-sidebar-icon]')).toHaveClass(/bi-caret-left-fill/);
    await expect(toggle).toHaveText('');
    await toggle.click();
    await expect(page.locator('[data-run-sidebar-icon]')).toHaveClass(/bi-caret-right-fill/);
    await expect(page.locator('#run-sidebar')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Show athletes' }).and(page.locator('[data-run-sidebar-toggle]'))).toHaveAttribute('aria-expanded', 'false');

    await page.reload();
    await expect(page.locator('#run-sidebar')).toBeHidden();

    await page.locator('[data-run-sidebar-toggle]').click();
    await expect(page.locator('#run-sidebar')).toBeVisible();
  });

  test('on a phone the sidebar is a drawer opened by a button', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await expect(page.locator('#run-sidebar')).toBeHidden();
    await page.getByRole('button', { name: 'Show athletes' }).click();
    await expect(page.locator('#run-sidebar')).toBeVisible();
    await expect(page.locator('#run-sidebar').getByRole('listitem')).toHaveCount(2);
    await page.locator('#run-sidebar').getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('#run-sidebar')).toBeHidden();
  });
});
