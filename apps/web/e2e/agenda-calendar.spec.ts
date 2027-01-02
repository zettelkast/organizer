import { expect, test } from '@playwright/test';
import {
  CAL_DEFAULT,
  makeEntity,
  mockApi,
  mockOidc,
  PERSONAL,
  signedIn,
  STATUS_OPEN,
} from './mock.ts';

test.describe('Agenda & Calendar', () => {
  test.beforeEach(async ({ page }) => {
    await signedIn(page);
    await mockOidc(page);
  });

  test('Agenda: displays today tasks/events, toggles layers, opens sheet & expands', async ({
    page,
  }) => {
    const taskEntity = makeEntity({ title: 'Daily standup prep', isTask: true });
    const eventEntity = makeEntity({
      title: 'Team sync',
      event: {
        calendarId: CAL_DEFAULT,
        allDay: false,
        startLocal: '2026-06-15T10:00',
        endLocal: '2026-06-15T11:00',
        startDate: null,
        endDate: null,
        timezone: 'UTC',
        rrule: null,
        exceptions: {},
        location: 'Room A',
        startAt: '2026-06-15T10:00:00.000Z',
        endAt: '2026-06-15T11:00:00.000Z',
        recurrenceEndAt: null,
      },
    });
    await mockApi(page, {
      entities: [taskEntity, eventEntity],
      taskInstances: [
        {
          id: '00000000-0000-4000-8000-000000009101',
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

    await page.goto(`/s/${PERSONAL}/agenda`);
    await expect(page.getByRole('heading', { level: 1, name: 'Agenda' })).toBeVisible();
    await expect(page.getByText('Daily standup prep')).toBeVisible();
    await expect(page.getByText('Team sync')).toBeVisible();

    await page.getByRole('button', { name: 'Tasks layer' }).click();
    await page.getByRole('button', { name: 'Tasks layer' }).click();

    await page.getByRole('button', { name: 'Team sync' }).click();
    await expect(page.getByRole('button', { name: 'Expand to full page' })).toBeVisible();
    await page.getByRole('button', { name: 'Expand to full page' }).click();
    await expect(page).toHaveURL(new RegExp(`/s/${PERSONAL}/e/${eventEntity.id}$`));
  });

  test('Calendar: switches between Week and Month views and toggles Tasks layer', async ({
    page,
  }) => {
    await mockApi(page);

    await page.goto(`/s/${PERSONAL}/calendar`);
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();

    await page.getByRole('radio', { name: 'Month' }).click();
    await expect(page.getByRole('radio', { name: 'Month' })).toBeChecked();

    await page.getByRole('button', { name: 'Tasks layer' }).click();
  });
});
