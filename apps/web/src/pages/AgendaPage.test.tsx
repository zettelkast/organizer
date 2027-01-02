import type { AgendaResponse, ApiClient, Calendar, SpaceListEntry } from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { clearToasts, useToasts } from '../lib/toast.ts';
import { AgendaPage } from './AgendaPage.tsx';

vi.mock('../components/entity/EntityView.tsx', () => ({
  EntityView: ({
    entityId,
    mode,
    readOnly,
    onClose,
    onExpand,
  }: {
    entityId: string;
    mode?: string;
    readOnly?: boolean;
    onClose?: () => void;
    onExpand?: () => void;
  }) => (
    <div
      data-testid="mock-entity-view"
      data-entity-id={entityId}
      data-mode={mode}
      data-readonly={String(Boolean(readOnly))}
    >
      <button type="button" onClick={onClose}>
        Close sheet
      </button>
      <button type="button" onClick={onExpand}>
        Expand sheet
      </button>
    </div>
  ),
}));

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const CAL_WORK = '00000000-0000-4000-8000-000000000010';
const CAL_HIDDEN = '00000000-0000-4000-8000-000000000011';
const EV_NOW = '00000000-0000-4000-8000-000000000100';
const EV_TODAY = '00000000-0000-4000-8000-000000000101';
const EV_HIDDEN = '00000000-0000-4000-8000-000000000102';
const EV_TOMORROW = '00000000-0000-4000-8000-000000000103';
const TASK_OVERDUE = '00000000-0000-4000-8000-000000000200';
const INST_OVERDUE = '00000000-0000-4000-8000-000000000201';
const STATUS_TODO = '00000000-0000-4000-8000-000000000300';

function ToastReader() {
  const toasts = useToasts();
  return (
    <div data-testid="toasts">
      {toasts.map((t) => (
        <div key={t.id}>
          <span>{t.message}</span>
          {t.action && (
            <button type="button" onClick={t.action.onClick}>
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function makeMockApi(role: 'owner' | 'editor' | 'viewer' = 'owner') {
  const now = Date.now();
  const calendars: Calendar[] = [
    {
      id: CAL_WORK,
      spaceId: SPACE_ID,
      name: 'Work',
      color: 'cobalt',
      timezone: 'UTC',
      isDefault: true,
      position: 'a0',
      createdAt: '2027-01-01T00:00:00Z',
      createdBy: null,
      updatedAt: '2027-01-01T00:00:00Z',
      updatedBy: null,
      deletedAt: null,
      deletedBy: null,
      isVisible: true,
    },
    {
      id: CAL_HIDDEN,
      spaceId: SPACE_ID,
      name: 'Hidden Cal',
      color: 'rose',
      timezone: 'UTC',
      isDefault: false,
      position: 'a1',
      createdAt: '2027-01-01T00:00:00Z',
      createdBy: null,
      updatedAt: '2027-01-01T00:00:00Z',
      updatedBy: null,
      deletedAt: null,
      deletedBy: null,
      isVisible: false,
    },
  ];

  const agenda: AgendaResponse = {
    todayDate: '2027-01-02',
    tomorrowDate: '2027-01-03',
    overdue: [
      {
        kind: 'task',
        entityId: TASK_OVERDUE,
        instanceId: INST_OVERDUE,
        title: 'File tax receipt',
        status: {
          id: STATUS_TODO,
          spaceId: SPACE_ID,
          name: 'To do',
          category: 'open',
          color: 'slate',
          position: 'a0',
          isDefault: true,
          createdAt: '2027-01-01T00:00:00Z',
        },
        dueDate: '2027-01-01',
        completedAt: null,
        completedBy: null,
        isRoutine: false,
        assignees: [],
        version: 1,
        paraRole: 'inbox',
        links: [],
      },
    ],
    overdueTotal: 1,
    today: [
      {
        kind: 'event',
        entityId: EV_NOW,
        calendarId: CAL_WORK,
        key: 'k-now',
        title: 'Live standup',
        startsAt: new Date(now - 15 * 60_000).toISOString(),
        endsAt: new Date(now + 15 * 60_000).toISOString(),
        allDay: false,
        timezone: 'UTC',
        recurring: false,
        modified: false,
        location: 'Room A',
        dayIndex: 1,
        dayCount: 1,
        paraRole: 'inbox',
        links: [],
      },
      {
        kind: 'event',
        entityId: EV_TODAY,
        calendarId: CAL_WORK,
        key: 'k-today',
        title: 'Design review',
        startsAt: new Date(now + 2 * 3600_000).toISOString(),
        endsAt: new Date(now + 3 * 3600_000).toISOString(),
        allDay: false,
        timezone: 'UTC',
        recurring: false,
        modified: false,
        location: null,
        dayIndex: 1,
        dayCount: 1,
        paraRole: 'inbox',
        links: [],
      },
      {
        kind: 'event',
        entityId: EV_HIDDEN,
        calendarId: CAL_HIDDEN,
        key: 'k-hidden',
        title: 'Secret meeting',
        startsAt: new Date(now + 4 * 3600_000).toISOString(),
        endsAt: new Date(now + 5 * 3600_000).toISOString(),
        allDay: false,
        timezone: 'UTC',
        recurring: false,
        modified: false,
        location: null,
        dayIndex: 1,
        dayCount: 1,
        paraRole: 'inbox',
        links: [],
      },
    ],
    tomorrow: [
      {
        kind: 'event',
        entityId: EV_TOMORROW,
        calendarId: CAL_WORK,
        key: 'k-tmrw',
        title: 'Sprint planning',
        startsAt: '2027-01-03T10:00:00Z',
        endsAt: '2027-01-03T11:00:00Z',
        allDay: false,
        timezone: 'UTC',
        recurring: false,
        modified: false,
        location: null,
        dayIndex: 1,
        dayCount: 1,
        paraRole: 'inbox',
        links: [],
      },
    ],
    truncated: { today: false, tomorrow: false },
  };

  const spaces: SpaceListEntry[] = [
    {
      id: SPACE_ID,
      name: 'Personal',
      isPersonal: true,
      role,
      version: 1,
      memberCount: 1,
    },
  ];

  const completeTaskInstance = vi.fn().mockResolvedValue({
    id: INST_OVERDUE,
    entityId: TASK_OVERDUE,
    spaceId: SPACE_ID,
    statusId: STATUS_TODO,
    version: 2,
  });
  const undoTaskInstance = vi.fn().mockResolvedValue({
    id: INST_OVERDUE,
    entityId: TASK_OVERDUE,
    spaceId: SPACE_ID,
    statusId: STATUS_TODO,
    version: 3,
  });

  const api = {
    getSpaces: vi.fn().mockResolvedValue(spaces),
    listCalendars: vi.fn().mockResolvedValue({ calendars }),
    patchCalendarSettings: vi.fn().mockResolvedValue({}),
    listEntities: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    getAgenda: vi.fn().mockResolvedValue(agenda),
    completeTaskInstance,
    undoTaskInstance,
  } as unknown as ApiClient;

  return { api, completeTaskInstance, undoTaskInstance };
}

function renderAgenda(
  role: 'owner' | 'editor' | 'viewer' = 'owner',
  initialUrl = `/s/${SPACE_ID}/agenda`,
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const mocks = makeMockApi(role);
  render(
    <QueryClientProvider client={qc}>
      <ApiContext.Provider value={mocks.api}>
        <MemoryRouter initialEntries={[initialUrl]}>
          <Routes>
            <Route path="/s/:spaceId/agenda" element={<AgendaPage />} />
            <Route
              path="/s/:spaceId/e/:entityId"
              element={<div data-testid="full-entity-page" />}
            />
          </Routes>
          <ToastReader />
        </MemoryRouter>
      </ApiContext.Provider>
    </QueryClientProvider>,
  );
  return mocks;
}

describe('AgendaPage', () => {
  afterEach(() => {
    clearToasts();
  });

  it('renders NOW card, Overdue, Today, Tomorrow, and hides events from invisible calendars', async () => {
    renderAgenda();

    expect(await screen.findByTestId('agenda-now-card')).toBeInTheDocument();
    expect(screen.getByText('Live standup')).toBeInTheDocument();
    expect(screen.getByText('File tax receipt')).toBeInTheDocument();
    expect(screen.getByText('Design review')).toBeInTheDocument();
    expect(screen.getByText('Sprint planning')).toBeInTheDocument();
    expect(screen.queryByText('Secret meeting')).not.toBeInTheDocument();
  });

  it('toggles Tasks layer to hide and show overdue tasks', async () => {
    renderAgenda();

    expect(await screen.findByText('File tax receipt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tasks layer' }));
    await waitFor(() => {
      expect(screen.queryByText('File tax receipt')).not.toBeInTheDocument();
    });
  });

  it('opens EntityView in sheet mode when clicking an item and expands to full page', async () => {
    renderAgenda();

    fireEvent.click(await screen.findByRole('button', { name: 'Design review' }));
    const sheet = await screen.findByTestId('mock-entity-view');
    expect(sheet).toHaveAttribute('data-entity-id', EV_TODAY);
    expect(sheet).toHaveAttribute('data-mode', 'sheet');

    fireEvent.click(screen.getByRole('button', { name: 'Expand sheet' }));
    expect(await screen.findByTestId('full-entity-page')).toBeInTheDocument();
  });

  it('completes a task with an Undo toast for editors/owners', async () => {
    const { completeTaskInstance, undoTaskInstance } = renderAgenda('owner');

    const completeBtn = await screen.findByRole('button', { name: 'Complete File tax receipt' });
    fireEvent.click(completeBtn);

    await waitFor(() => expect(completeTaskInstance).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Task completed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(undoTaskInstance).toHaveBeenCalledTimes(1));
  });

  it('disables quick-complete for viewers', async () => {
    renderAgenda('viewer');

    const completeBtn = await screen.findByRole('button', { name: 'Complete File tax receipt' });
    expect(completeBtn).toBeDisabled();
  });
});
