import type { RegistryEntity, TaskExecutionLog, TaskStatus, TaskTimeLog } from '@organizer/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../App.tsx';
import { clearToasts } from '../lib/toast.ts';
import { API, server, testApi } from '../test/msw.ts';
import { TaskLogsPage } from './TaskLogsPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const E1 = '00000000-0000-4000-8000-000000000081';
const I1 = '00000000-0000-4000-8000-000000000082';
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

const TASK_ENTITY: RegistryEntity = {
  id: E1,
  spaceId: SPACE_ID,
  parentId: null,
  paraRole: 'inbox',
  title: 'Write docs',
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

const EXEC_LOG: TaskExecutionLog = {
  id: '101',
  spaceId: SPACE_ID,
  entityId: E1,
  instanceId: I1,
  fromStatusId: S_OPEN,
  toStatusId: S_DONE,
  changedBy: USER_ID,
  changedAt: '2027-01-02T10:30:00.000Z',
  note: null,
};

const TIME_LOG: TaskTimeLog = {
  id: '00000000-0000-4000-8000-000000000091',
  spaceId: SPACE_ID,
  entityId: E1,
  instanceId: I1,
  eventEntityId: null,
  userId: USER_ID,
  startedAt: '2027-01-02T09:00:00.000Z',
  endedAt: '2027-01-02T10:00:00.000Z',
  durationSeconds: 3600,
  note: 'Drafted section 1',
  createdAt: '2027-01-02T10:00:00.000Z',
};

function setupSpace(role: 'owner' | 'viewer' = 'owner') {
  server.use(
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
    http.get(`${API}/api/spaces/${SPACE_ID}/entities`, () =>
      HttpResponse.json({ items: [TASK_ENTITY], nextCursor: null }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-statuses`, () =>
      HttpResponse.json({ statuses: STATUSES }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-logs`, () =>
      HttpResponse.json({ items: [EXEC_LOG], nextCursor: null }),
    ),
    http.get(`${API}/api/entities/${E1}/time-logs`, () =>
      HttpResponse.json({ items: [TIME_LOG], nextCursor: null }),
    ),
  );
}

function renderTaskLogs() {
  return render(
    <MemoryRouter initialEntries={[`/s/${SPACE_ID}/task-logs`]}>
      <AppProviders api={testApi()}>
        <Routes>
          <Route path="/s/:spaceId/task-logs" element={<TaskLogsPage />} />
          <Route path="/s/:spaceId/e/:entityId" element={<div data-testid="full-page" />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe('TaskLogsPage', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('renders execution logs and switches to time logs tab with totals', async () => {
    const user = userEvent.setup();
    setupSpace('owner');

    renderTaskLogs();
    expect(await screen.findByRole('button', { name: 'Write docs' })).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Time logs' }));
    expect((await screen.findAllByText('Total: 1h')).length).toBeGreaterThan(0);
    expect(screen.getByText('Drafted section 1')).toBeInTheDocument();
  });

  it('disables time log creation for viewers', async () => {
    const user = userEvent.setup();
    setupSpace('viewer');

    renderTaskLogs();
    await user.click(await screen.findByRole('radio', { name: 'Time logs' }));
    expect((await screen.findAllByText('Total: 1h')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /Start timer/i })).toBeDisabled();
  });
});
