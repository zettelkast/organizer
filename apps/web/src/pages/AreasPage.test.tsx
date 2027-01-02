import type { RegistryEntity } from '@organizer/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../App.tsx';
import { Toaster } from '../components/Toaster.tsx';
import { clearToasts } from '../lib/toast.ts';
import { API, server, testApi } from '../test/msw.ts';
import { AreasPage } from './AreasPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const A1 = '00000000-0000-4000-8000-000000000031';

function makeArea(
  id: string,
  title: string,
  overrides: Partial<RegistryEntity> = {},
): RegistryEntity {
  return {
    id,
    spaceId: SPACE_ID,
    parentId: null,
    paraRole: 'area',
    title,
    description: '',
    position: 'a0',
    column: 0,
    homeChangedAt: '2027-01-01T00:00:00.000Z',
    activityAt: '2027-01-01T00:00:00.000Z',
    hasDoc: false,
    contentText: null,
    contentUpdatedAt: null,
    isTask: false,
    task: null,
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
    ...overrides,
  };
}

function setupSpace(role: 'owner' | 'viewer' = 'owner', areas: RegistryEntity[] = []) {
  server.use(
    http.get(`${API}/api/spaces`, () =>
      HttpResponse.json({
        spaces: [
          {
            id: SPACE_ID,
            name: 'Personal',
            isPersonal: true,
            role,
            memberCount: 1,
            version: 1,
          },
        ],
      }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/entities`, () =>
      HttpResponse.json({ items: areas, nextCursor: null }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-statuses`, () =>
      HttpResponse.json({ statuses: [] }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-instances`, () =>
      HttpResponse.json({ items: [], nextCursor: null }),
    ),
  );
}

function renderAreas() {
  return render(
    <MemoryRouter initialEntries={[`/s/${SPACE_ID}/areas`]}>
      <AppProviders api={testApi()}>
        <Toaster />
        <Routes>
          <Route path="/s/:spaceId/areas" element={<AreasPage />} />
          <Route path="/s/:spaceId/e/:entityId" element={<div data-testid="full-page" />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe('AreasPage', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('creates a new area and opens an area card in EntityView sheet', async () => {
    const user = userEvent.setup();
    const createdBodies: unknown[] = [];
    const area = makeArea(A1, 'Health');
    setupSpace('owner', [area]);

    server.use(
      http.post(`${API}/api/spaces/${SPACE_ID}/entities`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        createdBodies.push(body);
        return HttpResponse.json(
          makeArea('00000000-0000-4000-8000-000000000032', String(body.title)),
          {
            status: 201,
          },
        );
      }),
      http.get(`${API}/api/entities/${A1}`, () => HttpResponse.json(area)),
      http.get(`${API}/api/entities/${A1}/links`, () => HttpResponse.json({ links: [] })),
    );

    renderAreas();
    await user.click(await screen.findByRole('button', { name: 'New Area' }));
    await user.type(screen.getByLabelText('Area title'), 'Finance');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(createdBodies).toHaveLength(1);
    });
    expect(createdBodies[0]).toMatchObject({ title: 'Finance', paraRole: 'area' });

    await user.click(screen.getByRole('button', { name: 'Health' }));
    expect(await screen.findByTestId('entity-view')).toBeInTheDocument();
  });

  it('hides creation and reorder controls for viewers', async () => {
    const area = makeArea(A1, 'Health');
    setupSpace('viewer', [area]);

    renderAreas();
    expect(await screen.findByRole('button', { name: 'Health' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Area' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Switch column for Health')).not.toBeInTheDocument();
  });
});
