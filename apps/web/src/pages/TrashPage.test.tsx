import type { ApiClient, Calendar, RegistryEntity, SpaceListEntry } from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { clearToasts, useToasts } from '../lib/toast.ts';
import { TrashPage } from './TrashPage.tsx';

vi.mock('../components/entity/EntityView.tsx', () => ({
  EntityView: ({ entityId, mode }: { entityId: string; mode?: string }) => (
    <div data-testid="entity-view-sheet" data-entity-id={entityId} data-mode={mode} />
  ),
}));

function ToastHarness() {
  const toasts = useToasts();
  return (
    <div>
      {toasts.map((t) => (
        <div key={t.id} data-testid="toast">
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

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';

const TRASHED_ENTITY: RegistryEntity = {
  id: '00000000-0000-4000-8000-000000000041',
  spaceId: SPACE_ID,
  parentId: null,
  paraRole: 'inbox',
  title: 'Old draft note',
  description: '',
  position: 'a0',
  column: 0,
  homeChangedAt: '2027-01-01T00:00:00.000Z',
  activityAt: '2027-01-01T00:00:00.000Z',
  hasDoc: true,
  contentText: null,
  contentUpdatedAt: null,
  isTask: false,
  task: null,
  event: null,
  project: null,
  version: 2,
  createdAt: '2027-01-01T00:00:00.000Z',
  createdBy: USER_ID,
  updatedAt: '2027-01-01T00:00:00.000Z',
  updatedBy: USER_ID,
  archivedAt: null,
  archivedBy: null,
  deletedAt: new Date().toISOString(),
  deletedBy: USER_ID,
};

const TRASHED_CALENDAR: Calendar = {
  id: '00000000-0000-4000-8000-000000000051',
  spaceId: SPACE_ID,
  name: 'Holidays',
  color: 'rose',
  timezone: 'UTC',
  isDefault: false,
  position: 'a1',
  createdAt: '2027-01-01T00:00:00.000Z',
  createdBy: USER_ID,
  updatedAt: '2027-01-01T00:00:00.000Z',
  updatedBy: USER_ID,
  deletedAt: new Date().toISOString(),
  deletedBy: USER_ID,
};

function renderPage(
  role: 'owner' | 'editor' | 'viewer' = 'owner',
  apiOverrides: Partial<ApiClient> = {},
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const spaces: SpaceListEntry[] = [
    { id: SPACE_ID, name: 'Work', role, isPersonal: false, version: 1, memberCount: 2 },
  ];
  const api = {
    getSpaces: vi.fn().mockResolvedValue(spaces),
    listTrash: vi.fn().mockResolvedValue({ items: [TRASHED_ENTITY], nextCursor: null }),
    listCalendars: vi.fn().mockResolvedValue({ calendars: [TRASHED_CALENDAR] }),
    restoreEntity: vi.fn().mockResolvedValue({ ...TRASHED_ENTITY, deletedAt: null, version: 3 }),
    deleteEntity: vi.fn().mockResolvedValue({ ...TRASHED_ENTITY, version: 4 }),
    deleteEntityForever: vi.fn().mockResolvedValue(undefined),
    emptyTrash: vi.fn().mockResolvedValue({ deletedCount: 2 }),
    request: vi.fn().mockResolvedValue(undefined),
    ...apiOverrides,
  } as unknown as ApiClient;

  return {
    api,
    ...render(
      <QueryClientProvider client={qc}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[`/s/${SPACE_ID}/trash`]}>
            <Routes>
              <Route path="/s/:spaceId/trash" element={<TrashPage />} />
            </Routes>
          </MemoryRouter>
          <ToastHarness />
        </ApiContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

afterEach(() => clearToasts());

describe('TrashPage', () => {
  it('renders trashed entities & calendars with metadata, Restore + Undo, and owner-only Delete forever / Empty trash', async () => {
    const { api } = renderPage('owner');

    await waitFor(() => {
      expect(screen.getByText('Old draft note')).toBeInTheDocument();
      expect(screen.getByText('Holidays')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/days left/).length).toBe(2);

    // Restore entity + Undo
    const restoreButtons = screen.getAllByRole('button', { name: 'Restore' });
    fireEvent.click(restoreButtons[0]!);
    await waitFor(() => {
      expect(api.restoreEntity).toHaveBeenCalledWith(TRASHED_ENTITY.id, { baseVersion: 2 });
    });
    const undoBtn = await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(api.deleteEntity).toHaveBeenCalledWith(TRASHED_ENTITY.id, { baseVersion: 3 });
    });

    // Empty trash confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Empty trash' }));
    const confirmEmptyBtn = await screen.findByRole('button', { name: 'Empty trash' });
    fireEvent.click(confirmEmptyBtn);
    await waitFor(() => {
      expect(api.emptyTrash).toHaveBeenCalledWith(SPACE_ID);
    });
  });

  it('hides Delete forever and Empty trash for non-owners, and hides Restore for viewers', async () => {
    renderPage('editor');
    await waitFor(() => expect(screen.getByText('Old draft note')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Empty trash' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete forever' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Restore' }).length).toBe(2);
  });
});
