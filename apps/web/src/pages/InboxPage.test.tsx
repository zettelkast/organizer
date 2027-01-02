import type { RegistryEntity } from '@organizer/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { AppProviders } from '../App.tsx';
import { clearToasts } from '../lib/toast.ts';
import { API, server, testApi } from '../test/msw.ts';
import { InboxPage } from './InboxPage.tsx';

const SPACE_ID = '00000000-0000-4000-8000-000000000001';
const USER_ID = '00000000-0000-4000-8000-0000000000aa';
const E1 = '00000000-0000-4000-8000-000000000011';
const E2 = '00000000-0000-4000-8000-000000000012';

function makeEntity(
  id: string,
  title: string,
  overrides: Partial<RegistryEntity> = {},
): RegistryEntity {
  return {
    id,
    spaceId: SPACE_ID,
    parentId: null,
    paraRole: 'inbox',
    title,
    description: '',
    position: 'a0',
    column: 0,
    homeChangedAt: '2027-01-02T00:00:00.000Z',
    activityAt: '2027-01-02T00:00:00.000Z',
    hasDoc: false,
    contentText: null,
    contentUpdatedAt: null,
    isTask: false,
    task: null,
    event: null,
    project: null,
    version: 1,
    createdAt: '2027-01-02T00:00:00.000Z',
    createdBy: USER_ID,
    updatedAt: '2027-01-02T00:00:00.000Z',
    updatedBy: USER_ID,
    archivedAt: null,
    archivedBy: null,
    deletedAt: null,
    deletedBy: null,
    ...overrides,
  };
}

function setupSpace(
  role: 'owner' | 'editor' | 'viewer' = 'owner',
  inboxItems: RegistryEntity[] = [],
) {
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
    http.get(`${API}/api/spaces/${SPACE_ID}/entities`, ({ request }) => {
      const url = new URL(request.url);
      if (url.searchParams.get('paraRole') === 'inbox') {
        return HttpResponse.json({ items: inboxItems, nextCursor: null });
      }
      return HttpResponse.json({ items: [], nextCursor: null });
    }),
    http.get(`${API}/api/spaces/${SPACE_ID}/calendars`, () => HttpResponse.json({ calendars: [] })),
  );
}

function renderInbox(initialEntry = `/s/${SPACE_ID}/inbox`) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppProviders api={testApi()}>
        <Routes>
          <Route path="/s/:spaceId/inbox" element={<InboxPage />} />
          <Route path="/s/:spaceId/e/:entityId" element={<div data-testid="full-entity-page" />} />
        </Routes>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe('InboxPage', () => {
  beforeEach(() => {
    clearToasts();
  });

  it('captures a new inbox item with task prefix', async () => {
    const user = userEvent.setup();
    const createdBodies: unknown[] = [];
    const items: RegistryEntity[] = [];
    setupSpace('owner', items);

    server.use(
      http.post(`${API}/api/spaces/${SPACE_ID}/entities`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        createdBodies.push(body);
        const created = makeEntity(E1, String(body.title), { isTask: Boolean(body.isTask) });
        items.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    );

    renderInbox();
    const input = await screen.findByLabelText('Capture to Inbox');
    await user.type(input, 't: Buy groceries');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => {
      expect(createdBodies).toHaveLength(1);
    });
    expect(createdBodies[0]).toMatchObject({
      title: 'Buy groceries',
      paraRole: 'inbox',
      isTask: true,
    });
  });

  it('opens EntityView in sheet mode when clicking an inbox row', async () => {
    const user = userEvent.setup();
    const item = makeEntity(E1, 'Read spec');
    setupSpace('owner', [item]);
    server.use(
      http.get(`${API}/api/entities/${E1}`, () => HttpResponse.json(item)),
      http.get(`${API}/api/entities/${E1}/links`, () => HttpResponse.json({ links: [] })),
    );

    renderInbox();
    await user.click(await screen.findByRole('button', { name: 'Read spec' }));

    expect(await screen.findByTestId('entity-view')).toBeInTheDocument();
  });

  it('supports batch archive with a single Undo toast', async () => {
    const user = userEvent.setup();
    const item1 = makeEntity(E1, 'First note');
    const item2 = makeEntity(E2, 'Second note');
    const archivedIds: string[] = [];
    setupSpace('owner', [item1, item2]);

    server.use(
      http.post(`${API}/api/entities/:id/archive`, ({ params }) => {
        const id = String(params.id);
        archivedIds.push(id);
        const base = id === E1 ? item1 : item2;
        return HttpResponse.json({
          ...base,
          version: base.version + 1,
          archivedAt: '2027-01-03T00:00:00.000Z',
        });
      }),
    );

    renderInbox();
    await user.click(await screen.findByRole('button', { name: 'Select' }));
    await user.click(screen.getByLabelText('Select First note'));
    await user.click(screen.getByLabelText('Select Second note'));
    await user.click(screen.getByRole('button', { name: 'Archive' }));

    await waitFor(() => {
      expect(archivedIds).toHaveLength(2);
    });
    expect(await screen.findByText('Archived 2 items')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('hides capture, select mode, and row actions for viewers', async () => {
    const item = makeEntity(E1, 'Read-only item');
    setupSpace('viewer', [item]);

    renderInbox();
    expect(await screen.findByRole('button', { name: 'Read-only item' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Capture to Inbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Actions for Read-only item')).not.toBeInTheDocument();
  });
});
