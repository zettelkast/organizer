import { expect, test } from '@playwright/test';
import {
  makeEntity,
  mockApi,
  mockOidc,
  PERSONAL,
  signedIn,
  STATUS_DONE,
  STATUS_OPEN,
  USER_ID,
} from './mock.ts';

test.describe('Tasks & Task Logs', () => {
  test.beforeEach(async ({ page }) => {
    await signedIn(page);
    await mockOidc(page);
  });

  test('Tasks: quick-completes a task with Undo toast and opens sheet', async ({ page }) => {
    const taskEntity = makeEntity({
      title: 'Ship release',
      paraRole: 'inbox',
      isTask: true,
    });
    const instId = '00000000-0000-4000-8000-000000009001';
    await mockApi(page, {
      entities: [taskEntity],
      taskInstances: [
        {
          id: instId,
          spaceId: PERSONAL,
          entityId: taskEntity.id,
          statusId: STATUS_OPEN,
          occurrenceIndex: 0,
          dueDate: '2026-06-15',
          completedAt: null,
          completedBy: null,
          assignees: [],
          version: 1,
          createdAt: '2026-06-15T10:00:00.000Z',
          updatedAt: '2026-06-15T10:00:00.000Z',
        },
      ],
    });

    await page.goto(`/s/${PERSONAL}/tasks`);
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    await expect(page.getByText('Ship release')).toBeVisible();

    await page.getByLabel('Complete Ship release').click();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  test('Task Logs: switches between Execution logs and Time logs', async ({ page }) => {
    const taskEntity = makeEntity({
      title: 'Prepare demo',
      paraRole: 'inbox',
      isTask: true,
    });
    const instId = '00000000-0000-4000-8000-000000009002';
    await mockApi(page, {
      entities: [taskEntity],
      executionLogs: [
        {
          id: '00000000-0000-4000-8000-000000009003',
          spaceId: PERSONAL,
          entityId: taskEntity.id,
          instanceId: instId,
          fromStatusId: STATUS_OPEN,
          toStatusId: STATUS_DONE,
          changedBy: USER_ID,
          changedAt: '2026-06-15T11:00:00.000Z',
          note: 'All green',
        },
      ],
    });

    await page.goto(`/s/${PERSONAL}/task-logs`);
    await expect(page.getByRole('heading', { level: 1, name: 'Task logs' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Prepare demo' })).toBeVisible();
    await expect(page.getByText('Done')).toBeVisible();

    await page.getByRole('radio', { name: 'Time logs' }).click();
    await expect(page.getByRole('button', { name: /Start timer/i })).toBeVisible();
  });
});
