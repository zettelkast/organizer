import type { RegistryEntity } from '@organizer/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../App.tsx';
import { clearToasts } from '../lib/toast.ts';
import { API, server, testApi } from '../test/msw.ts';
import { ResourcesPage } from './ResourcesPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const R1 = '00000000-0000-4000-8000-000000000041';
const R2 = '00000000-0000-4000-8000-000000000042';

function makeResource(id: string, title: string, parentId: string | null = null): RegistryEntity {
  return {
    id,
    spaceId: SPACE_ID,
    parentId,
    paraRole: 'resource',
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
  };
}

function setupSpace(role: 'owner' | 'viewer' = 'owner', resources: RegistryEntity[] = []) {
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
      HttpResponse.json({ items: resources, nextCursor: null }),
    ),
    http.get(`${API}/api/entities/:id/links`, () => HttpResponse.json({ links: [] })),
  );
}

function renderResources(path = `/s/${SPACE_ID}/resources`) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders api={testApi()}>
        <Routes>
          <Route path="/s/:spaceId/resources" element={<ResourcesPage />} />
          <Route path="/s/:spaceId/resources/:entityId" element={<ResourcesPage />} />
          <Route path="/s/:spaceId/e/:entityId" element={<div data-testid="full-page" />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe('ResourcesPage', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('renders hierarchical tree and breadcrumbs for nested resources', async () => {
    const rootRes = makeResource(R1, 'Engineering', null);
    const childRes = makeResource(R2, 'Runbooks', R1);
    setupSpace('owner', [rootRes, childRes]);

    renderResources(`/s/${SPACE_ID}/resources/${R2}`);

    expect(await screen.findByRole('heading', { name: 'Runbooks' })).toBeInTheDocument();
    expect(screen.getByRole('tree', { name: 'Resources tree' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('Engineering');
  });

  it('shows error toast when reparenting returns cycle error', async () => {
    const user = userEvent.setup();
    const rootRes = makeResource(R1, 'Engineering', null);
    const childRes = makeResource(R2, 'Runbooks', R1);
    setupSpace('owner', [rootRes, childRes]);

    server.use(
      http.post(`${API}/api/entities/${R1}/move`, () =>
        HttpResponse.json({ error: 'cycle', message: 'Cycle detected' }, { status: 400 }),
      ),
    );

    renderResources(`/s/${SPACE_ID}/resources/${R1}`);
    const select = await screen.findByRole('combobox', { name: 'Move resource to parent' });
    await user.click(select);
    await user.click(await screen.findByRole('option', { name: 'Runbooks' }));

    expect(await screen.findByText('Cannot move a resource inside itself.')).toBeInTheDocument();
  });

  it('hides New Resource and reparent controls for viewers', async () => {
    const rootRes = makeResource(R1, 'Engineering', null);
    setupSpace('viewer', [rootRes]);

    renderResources(`/s/${SPACE_ID}/resources/${R1}`);
    expect(await screen.findByRole('heading', { name: 'Engineering' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Resource' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Move resource to parent' }),
    ).not.toBeInTheDocument();
  });
});
