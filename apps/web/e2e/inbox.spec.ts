import { expect, test } from '@playwright/test';
import { makeEntity, mockApi, mockOidc, PERSONAL, signedIn } from './mock.ts';

test.describe('Inbox', () => {
  test.beforeEach(async ({ page }) => {
    await signedIn(page);
    await mockOidc(page);
  });

  test('captures a new item, opens it in the right-hand sheet, and expands to /e/:id', async ({
    page,
  }) => {
    await mockApi(page, {
      entities: [makeEntity({ title: 'Existing note', paraRole: 'inbox' })],
    });

    await page.goto(`/s/${PERSONAL}/inbox`);
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    await expect(page.getByText('Existing note')).toBeVisible();

    // Quick capture
    await page.getByLabel('Capture to Inbox').fill('Buy coffee beans');
    await page.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByText('Buy coffee beans')).toBeVisible();

    // Open in right-hand EntityView sheet
    await page.getByRole('button', { name: 'Buy coffee beans', exact: true }).click();
    await expect(page).toHaveURL(/\?entity=/);
    await expect(page.getByRole('button', { name: 'Expand to full page' })).toBeVisible();

    // Expand to full EntityPage
    await page.getByRole('button', { name: 'Expand to full page' }).click();
    await expect(page).toHaveURL(new RegExp(`/s/${PERSONAL}/e/[0-9a-f-]+$`));
  });

  test('batch selects inbox items and archives with Undo toast', async ({ page }) => {
    await mockApi(page, {
      entities: [
        makeEntity({ title: 'First note', paraRole: 'inbox' }),
        makeEntity({ title: 'Second note', paraRole: 'inbox' }),
      ],
    });

    await page.goto(`/s/${PERSONAL}/inbox`);
    await page.getByRole('button', { name: 'Select' }).click();
    await page.getByLabel('Select First note').click();
    await page.getByLabel('Select Second note').click();
    await page.getByRole('button', { name: 'Archive' }).click();

    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(page.getByText('First note')).toHaveCount(0);
    await expect(page.getByText('Second note')).toHaveCount(0);
  });
});
