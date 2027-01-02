import type { ApiClient, RegistryEntity, SpaceListEntry } from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { clearToasts, useToasts } from '../lib/toast.ts';
import { ArchivePage } from './ArchivePage.tsx';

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

function makeArchived(overrides: Partial<RegistryEntity> = {}): RegistryEntity {
  return {
    id: '00000000-0000-4000-8000-000000000031',
    spaceId: SPACE_ID,
    parentId: null,
    paraRole: 'project',
    title: '2026 Website Redesign',
    description: '',
    position: 'a0',
    column: 0,
    homeChangedAt: '2026-12-01T00:00:00.000Z',
    activityAt: '2026-12-01T00:00:00.000Z',
    hasDoc: true,
    contentText: null,
    contentUpdatedAt: null,
    isTask: false,
    task: null,
    event: null,
    project: null,
    version: 3,
    createdAt: '2026-10-01T00:00:00.000Z',
    createdBy: USER_ID,
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: USER_ID,
    archivedAt: '2026-12-15T10:00:00.000Z',
    archivedBy: USER_ID,
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

function renderPage(role: 'owner' | 'viewer' = 'owner', apiOverrides: Partial<ApiClient> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const spaces: SpaceListEntry[] = [
    { id: SPACE_ID, name: 'Personal', role, isPersonal: true, version: 1, memberCount: 1 },
  ];
  const archived = makeArchived();
  const api = {
    getSpaces: vi.fn().mockResolvedValue(spaces),
    listArchive: vi.fn().mockResolvedValue({ items: [archived], nextCursor: null }),
    unarchiveEntity: vi.fn().mockResolvedValue({ ...archived, archivedAt: null, version: 4 }),
    archiveEntity: vi.fn().mockResolvedValue({ ...archived, version: 5 }),
    ...apiOverrides,
  } as unknown as ApiClient;

  return {
    api,
    archived,
    ...render(
      <QueryClientProvider client={qc}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[`/s/${SPACE_ID}/archive`]}>
            <Routes>
              <Route path="/s/:spaceId/archive" element={<ArchivePage />} />
            </Routes>
          </MemoryRouter>
          <ToastHarness />
        </ApiContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

afterEach(() => clearToasts());

describe('ArchivePage', () => {
  it('groups archived entities, opens read-only preview sheet, and supports Unarchive with Undo toast', async () => {
    const { api, archived } = renderPage('owner');

    await waitFor(() => {
      expect(screen.getByText('Projects (1)')).toBeInTheDocument();
      expect(screen.getByText('2026 Website Redesign')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '2026 Website Redesign' }));
    const sheet = await screen.findByTestId('entity-view-sheet');
    expect(sheet).toHaveAttribute('data-entity-id', archived.id);
    expect(sheet).toHaveAttribute('data-mode', 'sheet');
    expect(sheet).toHaveAttribute('data-readonly', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Unarchive' }));
    await waitFor(() => {
      expect(api.unarchiveEntity).toHaveBeenCalledWith(archived.id, { baseVersion: 3 });
    });

    const undoBtn = await screen.findByRole('button', { name: 'Undo' });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(api.archiveEntity).toHaveBeenCalledWith(archived.id, { baseVersion: 4 });
    });
  });

  it('hides Unarchive button for viewers', async () => {
    renderPage('viewer');
    await waitFor(() => {
      expect(screen.getByText('2026 Website Redesign')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Unarchive' })).not.toBeInTheDocument();
  });
});
