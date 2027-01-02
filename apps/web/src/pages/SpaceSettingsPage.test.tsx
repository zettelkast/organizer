import {
  ApiError,
  type ApiClient,
  type Calendar,
  type MeResponse,
  type SpaceListEntry,
  type TaskStatus,
} from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { SpaceSettingsPage } from './SpaceSettingsPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';

const ME: MeResponse = {
  id: USER_ID,
  name: 'Owner',
  displayName: 'Owner',
  customName: null,
  email: 'owner@example.com',
  emailVerified: true,
  avatarUrl: null,
  personalSpaceId: '00000000-0000-4000-8000-000000000099',
  preferences: {
    theme: 'light',
    style: 'calm',
    dateFormat: 'dmy',
    timeFormat: '24h',
    weekStart: 'monday',
  },
};

const CALENDARS: Calendar[] = [
  {
    id: '00000000-0000-4000-8000-000000000201',
    spaceId: SPACE_ID,
    name: 'Main',
    color: 'cobalt',
    timezone: 'UTC',
    isDefault: true,
    position: 'a0',
    createdAt: '2027-01-01T00:00:00.000Z',
    createdBy: USER_ID,
    updatedAt: '2027-01-01T00:00:00.000Z',
    updatedBy: USER_ID,
    deletedAt: null,
    deletedBy: null,
  },
  {
    id: '00000000-0000-4000-8000-000000000202',
    spaceId: SPACE_ID,
    name: 'Team',
    color: 'emerald',
    timezone: 'UTC',
    isDefault: false,
    position: 'a1',
    createdAt: '2027-01-01T00:00:00.000Z',
    createdBy: USER_ID,
    updatedAt: '2027-01-01T00:00:00.000Z',
    updatedBy: USER_ID,
    deletedAt: null,
    deletedBy: null,
  },
];

const STATUSES: TaskStatus[] = [
  {
    id: '00000000-0000-4000-8000-000000000301',
    spaceId: SPACE_ID,
    name: 'Todo',
    category: 'open',
    color: 'cobalt',
    position: 'a0',
    isDefault: true,
    createdAt: '2027-01-01T00:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000302',
    spaceId: SPACE_ID,
    name: 'Backlog',
    category: 'open',
    color: 'slate',
    position: 'a1',
    isDefault: false,
    createdAt: '2027-01-01T00:00:00.000Z',
  },
  {
    id: '00000000-0000-4000-8000-000000000303',
    spaceId: SPACE_ID,
    name: 'Done',
    category: 'done',
    color: 'emerald',
    position: 'a0',
    isDefault: false,
    createdAt: '2027-01-01T00:00:00.000Z',
  },
];

function renderPage(role: 'owner' | 'viewer' = 'owner', apiOverrides: Partial<ApiClient> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const spaces: SpaceListEntry[] = [
    { id: SPACE_ID, name: 'Engineering', role, isPersonal: false, version: 1, memberCount: 2 },
  ];
  const request = vi.fn((method: string, path: string) => {
    if (method === 'GET' && path.endsWith('/members')) {
      return Promise.resolve({
        members: [
          {
            userId: USER_ID,
            name: 'Owner',
            email: 'owner@example.com',
            avatarUrl: null,
            role: 'owner',
          },
        ],
      });
    }
    if (method === 'GET' && path.endsWith('/members?former=true')) {
      return Promise.resolve({
        members: [
          {
            userId: '00000000-0000-4000-8000-0000000000bb',
            name: 'Former',
            email: null,
            avatarUrl: null,
            leftAt: '2027-01-01T00:00:00.000Z',
          },
        ],
      });
    }
    if (method === 'GET' && path.endsWith('/invites')) {
      return Promise.resolve({ items: [] });
    }
    return Promise.resolve({});
  });

  const api = {
    getMe: vi.fn().mockResolvedValue(ME),
    getSpaces: vi.fn().mockResolvedValue(spaces),
    listCalendars: vi.fn().mockResolvedValue({ calendars: CALENDARS }),
    createCalendar: vi.fn().mockResolvedValue({
      ...CALENDARS[1],
      id: '00000000-0000-4000-8000-000000000203',
      name: 'Releases',
    }),
    patchCalendar: vi.fn().mockResolvedValue(CALENDARS[1]),
    deleteCalendar: vi.fn().mockResolvedValue(undefined),
    listTaskStatuses: vi.fn().mockResolvedValue({ statuses: STATUSES }),
    createTaskStatus: vi.fn().mockResolvedValue({
      ...STATUSES[0],
      id: '00000000-0000-4000-8000-000000000304',
      name: 'Blocked',
    }),
    patchTaskStatus: vi.fn().mockResolvedValue(STATUSES[0]),
    deleteTaskStatus: vi.fn().mockRejectedValue(new ApiError(409, 'in_use', null, null)),
    request,
    ...apiOverrides,
  } as unknown as ApiClient;

  return {
    api,
    request,
    ...render(
      <QueryClientProvider client={qc}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[`/s/${SPACE_ID}/settings`]}>
            <Routes>
              <Route path="/s/:spaceId/settings" element={<SpaceSettingsPage />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

describe('SpaceSettingsPage', () => {
  it('manages calendars, task statuses (including last-in-category and in-use errors), members, and invites', async () => {
    const { api } = renderPage('owner');

    await waitFor(() => {
      expect(screen.getByText('Main')).toBeInTheDocument();
      expect(screen.getByText('Team')).toBeInTheDocument();
      expect(screen.getByText('Todo')).toBeInTheDocument();
      expect(screen.getByText('Backlog')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Delete status Done' })).toBeInTheDocument();
      expect(screen.getByText('Former')).toBeInTheDocument();
    });

    // Default calendar cannot be deleted
    expect(screen.getByRole('button', { name: 'Delete calendar Main' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete calendar Team' })).not.toBeDisabled();

    // Create a calendar
    fireEvent.change(screen.getByLabelText('New calendar'), { target: { value: 'Releases' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add calendar' }));
    await waitFor(() => {
      expect(api.createCalendar).toHaveBeenCalledWith(SPACE_ID, {
        name: 'Releases',
        color: 'cobalt',
      });
    });

    // Last-in-category status ('Done') cannot be deleted
    expect(screen.getByRole('button', { name: 'Delete status Done' })).toBeDisabled();

    // Attempting to delete in-use status ('Backlog') shows clear error in ConfirmDialog
    fireEvent.click(screen.getByRole('button', { name: 'Delete status Backlog' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete status' }));
    expect(
      await screen.findByText('This status is currently used by tasks and cannot be deleted.'),
    ).toBeInTheDocument();
  });

  it('renders read-only controls for viewers', async () => {
    renderPage('viewer');
    await waitFor(() => expect(screen.getByText('Main')).toBeInTheDocument());
    expect(screen.getByLabelText('Space name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add calendar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add status' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete space' })).not.toBeInTheDocument();
  });
});
