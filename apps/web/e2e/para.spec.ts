import { expect, test } from '@playwright/test';
import { makeEntity, mockApi, mockOidc, PERSONAL, signedIn } from './mock.ts';

test.describe('PARA screens (Projects, Areas, Resources)', () => {
  test.beforeEach(async ({ page }) => {
    await signedIn(page);
    await mockOidc(page);
  });

  test('Projects: lists active/completed projects and opens entity sheet', async ({ page }) => {
    await mockApi(page, {
      entities: [
        makeEntity({
          title: 'Launch v2',
          paraRole: 'project',
          project: { projectStatus: 'active', deadline: '2026-07-01' },
        }),
        makeEntity({
          title: 'Legacy migration',
          paraRole: 'project',
          project: { projectStatus: 'completed', deadline: null },
        }),
      ],
    });

    await page.goto(`/s/${PERSONAL}/projects`);
    await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    await expect(page.getByText('Launch v2')).toBeVisible();

    await page.getByRole('radio', { name: 'Completed' }).click();
    await expect(page.getByText('Legacy migration')).toBeVisible();

    await page.getByRole('radio', { name: 'Active' }).click();
    await page.getByRole('button', { name: 'Launch v2', exact: true }).click();
    await expect(page).toHaveURL(/\?entity=/);
  });

  test('Areas: creates a new area and opens an area in the sheet', async ({ page }) => {
    await mockApi(page, {
      entities: [makeEntity({ title: 'Health', paraRole: 'area' })],
    });

    await page.goto(`/s/${PERSONAL}/areas`);
    await expect(page.getByRole('heading', { level: 1, name: 'Areas' })).toBeVisible();
    await expect(page.getByText('Health')).toBeVisible();

    await page.getByRole('button', { name: 'New area' }).click();
    await page.getByLabel('Area title').fill('Finance');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('Finance')).toBeVisible();

    await page.getByRole('button', { name: 'Health', exact: true }).click();
    await expect(page).toHaveURL(/\?entity=/);
  });

  test('Resources: renders nested tree and navigates breadcrumb', async ({ page }) => {
    const root = makeEntity({ title: 'Engineering', paraRole: 'resource' });
    const child = makeEntity({ title: 'Runbooks', paraRole: 'resource', parentId: root.id });
    await mockApi(page, { entities: [root, child] });

    await page.goto(`/s/${PERSONAL}/resources/${child.id}`);
    await expect(page.getByRole('tree', { name: 'Resources tree' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Engineering');
    await expect(page.getByRole('heading', { name: 'Runbooks' })).toBeVisible();
  });
});
