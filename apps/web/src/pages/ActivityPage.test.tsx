import type { ActivityEntry, ApiClient, SpaceListEntry, TaskExecutionLog } from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { ActivityPage } from './ActivityPage.tsx';

vi.mock('../components/entity/EntityView.tsx', () => ({
  EntityView: ({
    entityId,
    mode,
    readOnly,
  }: {
    entityId: string;
    mode?: string;
    readOnly?: boolean;
  }) => (
    <div
      data-testid="entity-view-sheet"
      data-entity-id={entityId}
      data-mode={mode}
      data-readonly={String(readOnly)}
    />
  ),
}));

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const ENTITY_ID = '00000000-0000-4000-8000-000000000021';
const STATUS_OPEN = '00000000-0000-4000-8000-000000000101';
const STATUS_DONE = '00000000-0000-4000-8000-000000000102';

const ENTRY_1: ActivityEntry = {
  id: 'rev-1',
  spaceId: SPACE_ID,
  entityType: 'registry',
  entityId: ENTITY_ID,
  version: 2,
  op: 'update',
  source: 'user',
  changedFields: ['title'],
  actorId: '00000000-0000-4000-8000-0000000000aa',
  createdAt: '2027-01-02T12:00:00.000Z',
  restoredFrom: null,
  undidVersion: null,
  title: 'Launch checklist',
  paraRole: 'project',
};

const TASK_LOG_1: TaskExecutionLog = {
  id: 'log-1',
  spaceId: SPACE_ID,
  entityId: ENTITY_ID,
  instanceId: '00000000-0000-4000-8000-000000000099',
  fromStatusId: STATUS_OPEN,
  toStatusId: STATUS_DONE,
  changedBy: '00000000-0000-4000-8000-0000000000aa',
  changedAt: '2027-01-02T11:00:00.000Z',
  note: 'Finished review',
};

function renderPage(role: 'owner' | 'viewer' = 'owner', apiOverrides: Partial<ApiClient> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const spaces: SpaceListEntry[] = [
    { id: SPACE_ID, name: 'Work', role, isPersonal: false, version: 1, memberCount: 2 },
  ];
  const api = {
    getSpaces: vi.fn().mockResolvedValue(spaces),
    listActivity: vi.fn().mockResolvedValue({ items: [ENTRY_1], nextCursor: null }),
    listSpaceTaskLogs: vi.fn().mockResolvedValue({ items: [TASK_LOG_1], nextCursor: null }),
    listTaskStatuses: vi.fn().mockResolvedValue({
      statuses: [
        {
          id: STATUS_OPEN,
          spaceId: SPACE_ID,
          name: 'Open',
          category: 'open',
          color: 'cobalt',
          position: 'a0',
          isDefault: true,
          createdAt: '2027-01-01T00:00:00.000Z',
        },
        {
          id: STATUS_DONE,
          spaceId: SPACE_ID,
          name: 'Done',
          category: 'done',
          color: 'emerald',
          position: 'a1',
          isDefault: false,
          createdAt: '2027-01-01T00:00:00.000Z',
        },
      ],
    }),
    restoreEntityRevision: vi
      .fn()
      .mockResolvedValue({ id: ENTITY_ID, title: 'Launch checklist', spaceId: SPACE_ID }),
    ...apiOverrides,
  } as unknown as ApiClient;

  return {
    api,
    ...render(
      <QueryClientProvider client={qc}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[`/s/${SPACE_ID}/activity`]}>
            <Routes>
              <Route path="/s/:spaceId/activity" element={<ActivityPage />} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

describe('ActivityPage', () => {
  it('renders unified revisions and task logs and supports Undo for editors/owners', async () => {
    const { api } = renderPage('owner');

    await waitFor(() => {
      expect(screen.getByText('Launch checklist')).toBeInTheDocument();
      expect(screen.getByText('Status: Open → Done')).toBeInTheDocument();
    });

    const undoButtons = screen.getAllByRole('button', { name: 'Undo' });
    expect(undoButtons.length).toBe(2);

    fireEvent.click(undoButtons[0]!);
    await waitFor(() => {
      expect(api.restoreEntityRevision).toHaveBeenCalledWith(ENTITY_ID, 1, { baseVersion: 2 });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Launch checklist' }));
    const sheet = await screen.findByTestId('entity-view-sheet');
    expect(sheet).toHaveAttribute('data-entity-id', ENTITY_ID);
    expect(sheet).toHaveAttribute('data-mode', 'sheet');
  });

  it('hides Undo buttons for viewers', async () => {
    renderPage('viewer');
    await waitFor(() => {
      expect(screen.getByText('Launch checklist')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });
});
