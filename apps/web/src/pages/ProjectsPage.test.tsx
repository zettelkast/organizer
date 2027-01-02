import type { RegistryEntity } from '@organizer/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../App.tsx';
import { clearToasts } from '../lib/toast.ts';
import { API, server, testApi } from '../test/msw.ts';
import { ProjectsPage } from './ProjectsPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const P1 = '00000000-0000-4000-8000-000000000021';
const P2 = '00000000-0000-4000-8000-000000000022';

function makeProject(
  id: string,
  title: string,
  overrides: Partial<RegistryEntity> = {},
): RegistryEntity {
  return {
    id,
    spaceId: SPACE_ID,
    parentId: null,
    paraRole: 'project',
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
    project: { projectStatus: 'active', deadline: '2027-06-01' },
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

function setupSpace(role: 'owner' | 'viewer' = 'owner', projects: RegistryEntity[] = []) {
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
      HttpResponse.json({ items: projects, nextCursor: null }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-statuses`, () =>
      HttpResponse.json({ statuses: [] }),
    ),
    http.get(`${API}/api/spaces/${SPACE_ID}/task-instances`, () =>
      HttpResponse.json({ items: [], nextCursor: null }),
    ),
  );
}

function renderProjects() {
  return render(
    <MemoryRouter initialEntries={[`/s/${SPACE_ID}/projects`]}>
      <AppProviders api={testApi()}>
        <Routes>
          <Route path="/s/:spaceId/projects" element={<ProjectsPage />} />
          <Route path="/s/:spaceId/e/:entityId" element={<div data-testid="full-page" />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe('ProjectsPage', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('filters active vs completed projects and switches columns with Undo toast', async () => {
    const user = userEvent.setup();
    const activeProj = makeProject(P1, 'Launch v2', { column: 0 });
    const doneProj = makeProject(P2, 'Migrate DB', {
      column: 1,
      project: { projectStatus: 'completed', deadline: null },
    });
    const moveBodies: unknown[] = [];

    setupSpace('owner', [activeProj, doneProj]);
    server.use(
      http.post(`${API}/api/entities/${P1}/move`, async ({ request }) => {
        const body = await request.json();
        moveBodies.push(body);
        return HttpResponse.json({ ...activeProj, column: 1, version: 2 });
      }),
    );

    renderProjects();
    expect(await screen.findByRole('button', { name: 'Launch v2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Migrate DB' })).not.toBeInTheDocument();

    await user.click(screen.getByLabelText('Switch column for Launch v2'));
    await waitFor(() => {
      expect(moveBodies).toHaveLength(1);
    });
    expect(moveBodies[0]).toMatchObject({ baseVersion: 1, column: 1 });
    expect(await screen.findByText('Moved to right column')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Completed' }));
    expect(await screen.findByRole('button', { name: 'Migrate DB' })).toBeInTheDocument();
  });

  it('hides New Project and column controls for viewers', async () => {
    const proj = makeProject(P1, 'Launch v2');
    setupSpace('viewer', [proj]);

    renderProjects();
    expect(await screen.findByRole('button', { name: 'Launch v2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New Project' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Switch column for Launch v2')).not.toBeInTheDocument();
  });
});
