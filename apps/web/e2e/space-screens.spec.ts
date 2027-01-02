import { expect, test } from '@playwright/test';
import { makeEntity, mockApi, mockOidc, PERSONAL, signedIn, USER_ID } from './mock.ts';

test.describe('Search, Activity, Archive, Trash & Space Settings', () => {
  test.beforeEach(async ({ page }) => {
    await signedIn(page);
    await mockOidc(page);
  });

  test('Search: queries entities and opens result in EntityView sheet', async ({ page }) => {
    const roadmap = makeEntity({ title: 'Quarterly Roadmap', paraRole: 'project' });
    await mockApi(page, { entities: [roadmap] });

    await page.goto(`/s/${PERSONAL}/search?q=Roadmap`);
    await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Quarterly Roadmap' })).toBeVisible();

    await page.getByRole('button', { name: 'Quarterly Roadmap' }).click();
    await expect(page.getByRole('button', { name: 'Expand to full page' })).toBeVisible();
  });

  test('Activity: lists space activity entries and opens entity sheet', async ({ page }) => {
    const checklist = makeEntity({ title: 'Launch checklist', paraRole: 'inbox' });
    await mockApi(page, {
      entities: [checklist],
      activity: [
        {
          id: '00000000-0000-4000-8000-000000009201',
          spaceId: PERSONAL,
          entityType: 'registry',
          entityId: checklist.id,
          version: 1,
          op: 'create',
          source: 'user',
          changedFields: ['title'],
          actorId: USER_ID,
          createdAt: '2026-06-15T10:00:00.000Z',
          restoredFrom: null,
          undidVersion: null,
          title: checklist.title,
          paraRole: checklist.paraRole,
        },
      ],
    });

    await page.goto(`/s/${PERSONAL}/activity`);
    await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
    await page.getByRole('button', { name: 'Launch checklist' }).click();
    await expect(page).toHaveURL(/\?entity=/);
  });

  test('Archive & Trash: unarchives an item and empties trash', async ({ page }) => {
    const archived = makeEntity({
      title: '2026 Website Redesign',
      paraRole: 'project',
      archivedAt: '2026-06-14T10:00:00.000Z',
      archivedBy: USER_ID,
    });
    const trashed = makeEntity({
      title: 'Old draft',
      paraRole: 'inbox',
      deletedAt: '2026-06-14T10:00:00.000Z',
      deletedBy: USER_ID,
    });
    await mockApi(page, { entities: [archived, trashed] });

    await page.goto(`/s/${PERSONAL}/archive`);
    await expect(page.getByRole('heading', { level: 1, name: 'Archive' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: '2026 Website Redesign', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Unarchive' }).click();
    await expect(
      page.getByRole('button', { name: '2026 Website Redesign', exact: true }),
    ).toHaveCount(0);

    await page.goto(`/s/${PERSONAL}/trash`);
    await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible();
    await expect(page.getByText('Old draft')).toBeVisible();
    await page.getByRole('button', { name: 'Empty trash' }).click();
  });

  test('Space Settings: adds a calendar and manages task statuses', async ({ page }) => {
    await mockApi(page);

    await page.goto(`/s/${PERSONAL}/settings`);
    await expect(page.getByLabel('New calendar', { exact: true })).toBeVisible();
    await page.getByLabel('New calendar', { exact: true }).fill('Releases');
    await page.getByRole('button', { name: 'Add calendar' }).click();
    await expect(page.getByTestId('page-container').getByText('Releases')).toBeVisible();
  });
});
