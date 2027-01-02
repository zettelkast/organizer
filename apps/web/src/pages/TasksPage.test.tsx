import type { RegistryEntity, TaskInstance, TaskStatus } from '@organizer/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../App.tsx';
import { clearToasts } from '../lib/toast.ts';
import { API, server, testApi } from '../test/msw.ts';
import { TasksPage } from './TasksPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const E1 = '00000000-0000-4000-8000-000000000051';
const I1 = '00000000-0000-4000-8000-000000000061';
const S_OPEN = '00000000-0000-4000-8000-000000000071';
const S_DONE = '00000000-0000-4000-8000-000000000072';

const STATUSES: TaskStatus[] = [
  {
    id: S_OPEN,
    spaceId: SPACE_ID,
    name: 'Open',
    category: 'open',
    color: 'cobalt',
    position: 'a0',
    isDefault: true,
    createdAt: '2027-01-01T00:00:00.000Z',
  },
  {
    id: S_DONE,
    spaceId: SPACE_ID,
    name: 'Done',
    category: 'done',
    color: 'sage',
    position: 'a1',
    isDefault: false,
    createdAt: '2027-01-01T00:00:00.000Z',
  },
];

function makeTaskEntity(id: string, title: string): RegistryEntity {
  return {
    id,
    spaceId: SPACE_ID,
    parentId: null,
    paraRole: 'inbox',
    title,
    description: '',
    position: 'a0',
    column: 0,
    homeChangedAt: '2027-01-01T00:00:00.000Z',
    activityAt: '2027-01-01T00:00:00.000Z',
    hasDoc: false,
    contentText: null,
    contentUpdatedAt: null,
    isTask: true,
    task: {
      defaultAssigneeIds: [],
      repeatRule: null,
      repeatStart: null,
      repeatMode: 'by_schedule',
    },
    event: null,
    project: null,
    version: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
    createdBy: USER_ID,
    updatedAt: '2027-01-01T00:00:00.000Z',
    updatedBy: USER_ID,
    archivedAt: null,
    archivedBy: null,
    deletedAt: null,
    deletedBy: null,
  };
}

function makeInstance(
  id: string,
  entityId: string,
  overrides: Partial<TaskInstance> = {},
): TaskInstance {
  return {
    id,
    spaceId: SPACE_ID,
    entityId,
    statusId: S_OPEN,
    status: STATUSES[0],
    occurrenceIndex: 0,
    dueDate: '2027-01-05',
    completedAt: null,
    completedBy: null,
    assignees: [USER_ID],
    version: 1,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function setupSpace(
  role: 'owner' | 'viewer' = 'owner',
  entities: RegistryEntity[] = [],
  instances: TaskInstance[] = [],
) {
  server.use(
    http.get(`${API}/api/me`, () =>
      HttpResponse.json({
        id: USER_ID,
        name: 'Test User',
        displayName: 'Test User',
        customName: null,
        email: 'test@example.com',
        emailVerified: true,
        avatarUrl: null,
        preferences: {
          theme: 'system',
          weekStart: 'monday',
          style: 'calm',
          dateFormat: 'dmy',
          timeFormat: '24h',
        },
        personalSpaceId: SPACE_ID,
      }),
    ),
    http.get(`${API}/api/spaces`, () =>
      HttpResponse.json({
        spaces: [
          {
            id: SPACE_ID,
            name: 'Work',
            isPersonal: false,
            role,
            memberCount: 2,
            version: 1,
          },
        ],
      }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-statuses`, () =>
      HttpResponse.json({ statuses: STATUSES }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/entities`, () =>
      HttpResponse.json({ items: entities, nextCursor: null }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-instances`, () =>
      HttpResponse.json({ items: instances, nextCursor: null }),
    ),
  );
}

function renderTasks() {
  return render(
    <MemoryRouter initialEntries={[`/s/${SPACE_ID}/tasks`]}>
      <AppProviders api={testApi()}>
        <Routes>
          <Route path="/s/:spaceId/tasks" element={<TasksPage />} />
          <Route path="/s/:spaceId/e/:entityId" element={<div data-testid="full-page" />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe('TasksPage', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('renders tasks and completes an instance with Undo toast', async () => {
    const user = userEvent.setup();
    const entity = makeTaskEntity(E1, 'Ship release');
    const inst = makeInstance(I1, E1);
    let completedCalled = false;

    setupSpace('owner', [entity], [inst]);
    server.use(
      http.post(`${API}/api/task-instances/${I1}/complete`, () => {
        completedCalled = true;
        return HttpResponse.json({
          ...inst,
          statusId: S_DONE,
          status: STATUSES[1],
          version: 2,
          completedAt: '2027-01-02T12:00:00.000Z',
        });
      }),
    );

    renderTasks();
    expect(await screen.findByRole('button', { name: 'Ship release' })).toBeInTheDocument();

    await user.click(screen.getByLabelText('Complete Ship release'));
    await waitFor(() => {
      expect(completedCalled).toBe(true);
    });
    expect(await screen.findByText('Completed Ship release')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('hides quick-add and disables completion for viewers', async () => {
    const entity = makeTaskEntity(E1, 'Ship release');
    const inst = makeInstance(I1, E1);
    setupSpace('viewer', [entity], [inst]);

    renderTasks();
    expect(await screen.findByRole('button', { name: 'Ship release' })).toBeInTheDocument();
    expect(screen.queryByLabelText('New task title')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Complete Ship release')).toBeDisabled();
  });
});
