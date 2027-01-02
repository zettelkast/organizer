import type { ApiClient, Calendar, CalendarResponse, SpaceListEntry } from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { clearToasts, useToasts } from '../lib/toast.ts';
import { CalendarPage } from './CalendarPage.tsx';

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
const EV_SINGLE = '00000000-0000-4000-8000-000000000100';
const EV_RECURRING = '00000000-0000-4000-8000-000000000101';
const TASK_DUE = '00000000-0000-4000-8000-000000000200';
const INST_DUE = '00000000-0000-4000-8000-000000000201';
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
  const calendars: Calendar[] = [
    {
      id: CAL_WORK,
      spaceId: SPACE_ID,
      name: 'Work',
      color: 'emerald',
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
  ];

  const calendarData: CalendarResponse = {
    events: [
      {
        entityId: EV_SINGLE,
        calendarId: CAL_WORK,
        key: 'single-1',
        title: 'Team sync',
        startsAt: '2027-01-04T09:00:00Z',
        endsAt: '2027-01-04T10:00:00Z',
        allDay: false,
        timezone: 'UTC',
        recurring: false,
        modified: false,
        location: null,
        paraRole: 'inbox',
      },
      {
        entityId: EV_RECURRING,
        calendarId: CAL_WORK,
        key: 'rec-2027-01-04',
        title: 'Daily standup',
        startsAt: '2027-01-04T11:00:00Z',
        endsAt: '2027-01-04T11:30:00Z',
        allDay: false,
        timezone: 'UTC',
        recurring: true,
        modified: false,
        location: null,
        paraRole: 'inbox',
      },
    ],
    tasks: [
      {
        id: INST_DUE,
        entityId: TASK_DUE,
        spaceId: SPACE_ID,
        statusId: STATUS_TODO,
        occurrenceIndex: 0,
        dueDate: '2027-01-04',
        completedAt: null,
        completedBy: null,
        assignees: [],
        version: 1,
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
        title: 'Submit expense report',
        paraRole: 'inbox',
      },
    ],
    projects: [],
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

  const getEntity = vi.fn().mockImplementation((id: string) =>
    Promise.resolve({
      id,
      spaceId: SPACE_ID,
      title: 'Event',
      version: 1,
    }),
  );
  const patchEntity = vi.fn().mockImplementation((id: string) =>
    Promise.resolve({
      id,
      spaceId: SPACE_ID,
      title: 'Event',
      version: 2,
    }),
  );
  const patchOccurrence = vi.fn().mockImplementation((id: string) =>
    Promise.resolve({
      id,
      spaceId: SPACE_ID,
      title: 'Daily standup',
      version: 2,
    }),
  );
  const createEntity = vi.fn().mockResolvedValue({
    id: '00000000-0000-4000-8000-000000000999',
    spaceId: SPACE_ID,
    title: 'New event',
    version: 1,
  });

  const api = {
    getSpaces: vi.fn().mockResolvedValue(spaces),
    listCalendars: vi.fn().mockResolvedValue({ calendars }),
    patchCalendarSettings: vi.fn().mockResolvedValue({}),
    getCalendar: vi.fn().mockResolvedValue(calendarData),
    getEntity,
    patchEntity,
    patchOccurrence,
    createEntity,
    deleteEntity: vi.fn().mockResolvedValue({}),
  } as unknown as ApiClient;

  return { api, patchEntity, patchOccurrence, createEntity };
}

function renderCalendar(
  role: 'owner' | 'editor' | 'viewer' = 'owner',
  initialUrl = `/s/${SPACE_ID}/calendar?view=week&date=2027-01-04`,
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const mocks = makeMockApi(role);
  render(
    <QueryClientProvider client={qc}>
      <ApiContext.Provider value={mocks.api}>
        <MemoryRouter initialEntries={[initialUrl]}>
          <Routes>
            <Route path="/s/:spaceId/calendar" element={<CalendarPage />} />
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

describe('CalendarPage', () => {
  afterEach(() => {
    clearToasts();
  });

  it('renders Week view with events, all-day Tasks layer, and switches to Month view', async () => {
    renderCalendar();

    expect(await screen.findByText('Team sync')).toBeInTheDocument();
    expect(screen.getByText('Submit expense report')).toBeInTheDocument();

    // Toggle Tasks layer off
    fireEvent.click(screen.getByRole('button', { name: 'Tasks layer' }));
    await waitFor(() => {
      expect(screen.queryByText('Submit expense report')).not.toBeInTheDocument();
    });

    // Switch to Month view
    fireEvent.click(screen.getByRole('radio', { name: 'Month' }));
    expect(await screen.findByRole('grid', { name: 'Month calendar' })).toBeInTheDocument();
  });

  it('opens EntityView in sheet mode on event click and expands to full page', async () => {
    renderCalendar();

    fireEvent.click(await screen.findByRole('button', { name: /^Team sync/ }));
    const sheet = await screen.findByTestId('mock-entity-view');
    expect(sheet).toHaveAttribute('data-entity-id', EV_SINGLE);
    expect(sheet).toHaveAttribute('data-mode', 'sheet');

    fireEvent.click(screen.getByRole('button', { name: 'Expand sheet' }));
    expect(await screen.findByTestId('full-entity-page')).toBeInTheDocument();
  });

  it('prompts for recurring scope when resizing a recurring event and shows Undo toast', async () => {
    const { patchOccurrence } = renderCalendar('owner');

    const resizeBtn = await screen.findByTestId('resize-handle-rec-2027-01-04');
    fireEvent.click(resizeBtn);

    expect(await screen.findByText('Edit recurring event')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'This and following events' }));

    await waitFor(() => expect(patchOccurrence).toHaveBeenCalledTimes(1));
    expect(patchOccurrence).toHaveBeenCalledWith(
      EV_RECURRING,
      'rec-2027-01-04',
      expect.objectContaining({ scope: 'this_and_following' }),
    );
    expect(await screen.findByText('Event resized')).toBeInTheDocument();
  });

  it('disables create and resize actions for viewers', async () => {
    renderCalendar('viewer');

    expect(await screen.findByText('Team sync')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New event' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('resize-handle-single-1')).not.toBeInTheDocument();
  });
});
