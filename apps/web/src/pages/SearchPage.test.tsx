import type { ApiClient, SearchHit, SpaceListEntry } from '@organizer/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiContext } from '../api/context.tsx';
import { SearchPage } from './SearchPage.tsx';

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
      data-testid="entity-view-sheet"
      data-entity-id={entityId}
      data-mode={mode}
      data-readonly={String(readOnly)}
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
const HIT_1: SearchHit = {
  id: '00000000-0000-4000-8000-000000000011',
  spaceId: SPACE_ID,
  parentId: null,
  paraRole: 'project',
  title: 'Quarterly Roadmap',
  snippet: 'Plan the quarterly roadmap milestones',
  isTask: true,
  hasEvent: false,
  hasDoc: true,
  archivedAt: null,
  updatedAt: '2027-01-02T10:00:00.000Z',
};

const SPACES: SpaceListEntry[] = [
  { id: SPACE_ID, name: 'Personal', role: 'owner', isPersonal: true, version: 1, memberCount: 1 },
];

function renderPage(initialEntry: string, apiOverrides: Partial<ApiClient> = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const api = {
    getSpaces: vi.fn().mockResolvedValue(SPACES),
    search: vi.fn().mockResolvedValue({ items: [HIT_1], nextCursor: null }),
    ...apiOverrides,
  } as unknown as ApiClient;

  return {
    api,
    ...render(
      <QueryClientProvider client={qc}>
        <ApiContext.Provider value={api}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/s/:spaceId/search" element={<SearchPage />} />
              <Route path="/s/:spaceId/e/:entityId" element={<div>Expanded entity page</div>} />
            </Routes>
          </MemoryRouter>
        </ApiContext.Provider>
      </QueryClientProvider>,
    ),
  };
}

describe('SearchPage', () => {
  it('shows empty state before a query is entered', () => {
    renderPage(`/s/${SPACE_ID}/search`);
    expect(screen.getByText('Start typing to search')).toBeInTheDocument();
  });

  it('searches, highlights matches, and opens EntityView in sheet mode', async () => {
    const { api } = renderPage(`/s/${SPACE_ID}/search?q=roadmap`);

    await waitFor(() => {
      expect(screen.getByText('Quarterly Roadmap')).toBeInTheDocument();
    });
    expect(api.search).toHaveBeenCalledWith(
      expect.objectContaining({ q: 'roadmap', spaceId: SPACE_ID }),
    );

    const marks = document.querySelectorAll('mark');
    expect(marks.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Quarterly Roadmap' }));
    const sheet = await screen.findByTestId('entity-view-sheet');
    expect(sheet).toHaveAttribute('data-entity-id', HIT_1.id);
    expect(sheet).toHaveAttribute('data-mode', 'sheet');
    expect(sheet).toHaveAttribute('data-readonly', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Expand sheet' }));
    expect(await screen.findByText('Expanded entity page')).toBeInTheDocument();
  });

  it('passes trait, archive, and all-spaces filters to the search API', async () => {
    const search = vi.fn().mockResolvedValue({ items: [HIT_1], nextCursor: 'cursor-2' });
    renderPage(`/s/${SPACE_ID}/search?q=roadmap`, { search });

    await waitFor(() => expect(search).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByLabelText('Task'));
    fireEvent.click(screen.getByLabelText('Archive'));
    fireEvent.click(screen.getByLabelText('All spaces'));

    await waitFor(() => {
      expect(search).toHaveBeenLastCalledWith(
        expect.objectContaining({
          q: 'roadmap',
          isTask: 'true',
          includeArchived: 'true',
        }),
      );
      const lastArg = search.mock.calls[search.mock.calls.length - 1]?.[0];
      expect(lastArg.spaceId).toBeUndefined();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(search).toHaveBeenCalledWith(expect.objectContaining({ cursor: 'cursor-2' }));
    });
  });
});
