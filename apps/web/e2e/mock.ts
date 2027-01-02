import type { Page, Route } from '@playwright/test';

/**
 * A mocked Keycloak (discovery, authorize, token, revoke, end-session) and unified API for the e2e
 * tests: no real Keycloak or backend in CI. The app is built with these URLs
 * (playwright.config.ts `webServer.env`).
 */
export const AUTHORITY = 'https://auth.e2e.test/realms/myapps';
export const API = 'https://api.e2e.test';
export const APP = 'http://localhost:4173';
export const USER_KEY = `oidc.user:${AUTHORITY}:organizer`;

export const USER_ID = '00000000-0000-4000-8000-000000000001';
export const PERSONAL = '00000000-0000-4000-8000-000000000010';
export const FAMILY = '00000000-0000-4000-8000-000000000020';

export const CAL_DEFAULT = '00000000-0000-4000-8000-000000000101';
export const STATUS_OPEN = '00000000-0000-4000-8000-000000000201';
export const STATUS_IN_PROGRESS = '00000000-0000-4000-8000-000000000202';
export const STATUS_DONE = '00000000-0000-4000-8000-000000000203';

const NOW = '2026-06-15T10:00:00.000Z';
const TODAY = '2026-06-15';
const TOMORROW = '2026-06-16';

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

/** A JWT-shaped token (not signed: the app never verifies tokens, the API does). */
export function jwt(claims: Record<string, unknown>): string {
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}.c2ln`;
}

const cors = {
  'Access-Control-Allow-Origin': APP,
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
};

async function json(route: Route, status: number, body: unknown) {
  await route.fulfill({
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function tokens(expiresIn: number, scope = 'openid profile email offline_access') {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: AUTHORITY,
    sub: 'sub-alex',
    aud: 'organizer',
    iat: now,
    exp: now + expiresIn,
  };
  return {
    access_token: jwt({ ...claims, azp: 'organizer', typ: 'Bearer' }),
    id_token: jwt({ ...claims, name: 'Alex Morgan', email: 'alex@example.com' }),
    refresh_token: `refresh-${now}-${Math.random()}`,
    token_type: 'Bearer',
    expires_in: expiresIn,
    scope,
  };
}

export interface OidcMock {
  /** Authorize requests seen (their query). */
  authorize: URLSearchParams[];
  /** Grant types posted to the token endpoint. */
  grants: string[];
  /** End-session requests seen. */
  logout: URLSearchParams[];
  /** Revocation requests seen (their form). */
  revoke: URLSearchParams[];
}

export async function mockOidc(
  page: Page,
  opts: {
    expiresIn?: number;
    refreshFails?: boolean;
    /** The SSO session is gone: only refresh_token grants (offline tokens) succeed. */
    ssoExpired?: boolean;
    /** The revocation endpoint's status (default 200). */
    revokeStatus?: number;
    /** The scope the token endpoint grants (default with `offline_access`). */
    scope?: string;
  } = {},
): Promise<OidcMock> {
  const seen: OidcMock = { authorize: [], grants: [], logout: [], revoke: [] };
  await page.route(`${AUTHORITY}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname.endsWith('/.well-known/openid-configuration')) {
      const base = `${AUTHORITY}/protocol/openid-connect`;
      return json(route, 200, {
        issuer: AUTHORITY,
        authorization_endpoint: `${base}/auth`,
        token_endpoint: `${base}/token`,
        end_session_endpoint: `${base}/logout`,
        revocation_endpoint: `${base}/revoke`,
        userinfo_endpoint: `${base}/userinfo`,
        jwks_uri: `${base}/certs`,
        code_challenge_methods_supported: ['S256'],
      });
    }
    if (url.pathname.endsWith('/auth')) {
      seen.authorize.push(url.searchParams);
      if (opts.ssoExpired) return route.fulfill({ status: 200, body: 'Keycloak login page' });
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', 'code-1');
      back.searchParams.set('state', url.searchParams.get('state')!);
      return route.fulfill({ status: 302, headers: { Location: back.toString() } });
    }
    if (url.pathname.endsWith('/token')) {
      const form = new URLSearchParams(req.postData() ?? '');
      const grant = form.get('grant_type') ?? '';
      seen.grants.push(grant);
      if (grant === 'refresh_token' && opts.refreshFails)
        return json(route, 400, { error: 'invalid_grant' });
      if (grant !== 'refresh_token' && opts.ssoExpired)
        return json(route, 400, { error: 'invalid_grant' });
      return json(route, 200, tokens(opts.expiresIn ?? 300, opts.scope));
    }
    if (url.pathname.endsWith('/revoke')) {
      seen.revoke.push(new URLSearchParams(req.postData() ?? ''));
      return route.fulfill({ status: opts.revokeStatus ?? 200, headers: cors });
    }
    if (url.pathname.endsWith('/logout')) {
      seen.logout.push(url.searchParams);
      const to = url.searchParams.get('post_logout_redirect_uri') ?? `${APP}/`;
      return route.fulfill({ status: 302, headers: { Location: to } });
    }
    return json(route, 404, { error: 'not_found' });
  });
  return seen;
}

/** Seeds a signed-in OIDC user in localStorage before the page loads. */
export async function signedIn(
  page: Page,
  opts: { expiresIn?: number; scope?: string; accessToken?: string } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + (opts.expiresIn ?? 300);
  const claims = {
    iss: AUTHORITY,
    sub: 'sub-alex',
    aud: 'organizer',
    iat: now,
    exp: expiresAt,
    name: 'Alex Morgan',
    email: 'alex@example.com',
  };
  const user = {
    id_token: jwt(claims),
    access_token: opts.accessToken ?? jwt({ ...claims, azp: 'organizer', typ: 'Bearer' }),
    refresh_token: 'refresh-seed',
    token_type: 'Bearer',
    scope: opts.scope ?? 'openid profile email offline_access',
    profile: { sub: 'sub-alex', name: 'Alex Morgan', email: 'alex@example.com' },
    expires_at: expiresAt,
  };
  await page.addInitScript(
    ({ key, value }) => {
      // once per tab, so a sign-out is not undone by the next navigation
      if (sessionStorage.getItem('e2e.seeded')) return;
      sessionStorage.setItem('e2e.seeded', '1');
      localStorage.setItem(key, value);
    },
    { key: USER_KEY, value: JSON.stringify(user) },
  );
}

export interface MockSpace {
  id: string;
  name: string;
  isPersonal: boolean;
  role: 'owner' | 'editor' | 'viewer';
  version: number;
  memberCount: number;
}

export interface MockEntity {
  id: string;
  spaceId: string;
  parentId: string | null;
  paraRole: 'inbox' | 'project' | 'area' | 'resource';
  title: string;
  description: string;
  position: string;
  column: 0 | 1;
  homeChangedAt: string;
  activityAt: string;
  hasDoc: boolean;
  contentText: string | null;
  contentUpdatedAt: string | null;
  isTask: boolean;
  task: {
    defaultAssigneeIds: string[];
    repeatRule: string | null;
    repeatStart: string | null;
    repeatMode: 'by_schedule' | 'from_completion' | 'ask';
  } | null;
  event: {
    calendarId: string;
    allDay: boolean;
    startLocal: string | null;
    endLocal: string | null;
    startDate: string | null;
    endDate: string | null;
    timezone: string | null;
    rrule: string | null;
    exceptions: Record<string, unknown>;
    location: string | null;
    startAt: string | null;
    endAt: string | null;
    recurrenceEndAt: string | null;
  } | null;
  project: {
    projectStatus: 'active' | 'completed';
    deadline: string | null;
  } | null;
  version: number;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  archivedAt: string | null;
  archivedBy: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
}

export interface MockCalendar {
  id: string;
  spaceId: string;
  name: string;
  color: string;
  timezone: string;
  isDefault: boolean;
  position: string;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  isVisible?: boolean;
  colorOverride?: string | null;
}

export interface MockTaskStatus {
  id: string;
  spaceId: string;
  name: string;
  category: 'open' | 'in_progress' | 'done' | 'skipped';
  color: string;
  position: string;
  isDefault: boolean;
  createdAt: string;
}

export interface MockTaskInstance {
  id: string;
  spaceId: string;
  entityId: string;
  statusId: string;
  status?: MockTaskStatus;
  occurrenceIndex: number;
  dueDate: string | null;
  completedAt: string | null;
  completedBy: string | null;
  assignees: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MockExecutionLog {
  id: string;
  spaceId: string;
  entityId: string;
  instanceId: string;
  fromStatusId: string | null;
  toStatusId: string;
  changedBy: string | null;
  changedAt: string;
  note: string | null;
}

export interface MockTimeLog {
  id: string;
  spaceId: string;
  entityId: string;
  instanceId: string | null;
  eventEntityId: string | null;
  userId: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  note: string | null;
  createdAt: string;
}

export interface MockLink {
  id: string;
  spaceId: string;
  sourceId: string;
  targetId: string;
  position: string;
  createdBy: string | null;
  createdAt: string;
}

export interface MockActivityEntry {
  id: string;
  spaceId: string;
  entityType: 'space' | 'registry';
  entityId: string;
  version: number;
  op: 'create' | 'update' | 'delete' | 'restore';
  source: 'user' | 'system' | 'checkpoint' | 'manual';
  changedFields: string[];
  actorId: string | null;
  createdAt: string;
  restoredFrom: number | null;
  undidVersion: number | null;
  title?: string | null;
  paraRole?: 'inbox' | 'project' | 'area' | 'resource' | null;
}

let seq = 1000;
function nextUuid(): string {
  seq += 1;
  return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
}

export function makeEntity(overrides: Partial<MockEntity> & { title: string }): MockEntity {
  const isTask = overrides.isTask ?? false;
  const paraRole = overrides.paraRole ?? 'inbox';
  return {
    id: overrides.id ?? nextUuid(),
    spaceId: overrides.spaceId ?? PERSONAL,
    parentId: overrides.parentId ?? null,
    paraRole,
    title: overrides.title,
    description: overrides.description ?? '',
    position: overrides.position ?? 'a0',
    column: overrides.column ?? 0,
    homeChangedAt: overrides.homeChangedAt ?? NOW,
    activityAt: overrides.activityAt ?? NOW,
    hasDoc: overrides.hasDoc ?? false,
    contentText: overrides.contentText ?? null,
    contentUpdatedAt: overrides.contentUpdatedAt ?? null,
    isTask,
    task:
      overrides.task !== undefined
        ? overrides.task
        : isTask
          ? {
              defaultAssigneeIds: [],
              repeatRule: null,
              repeatStart: null,
              repeatMode: 'by_schedule',
            }
          : null,
    event: overrides.event ?? null,
    project:
      overrides.project !== undefined
        ? overrides.project
        : paraRole === 'project'
          ? { projectStatus: 'active', deadline: null }
          : null,
    version: overrides.version ?? 1,
    createdAt: overrides.createdAt ?? NOW,
    createdBy: overrides.createdBy !== undefined ? overrides.createdBy : USER_ID,
    updatedAt: overrides.updatedAt ?? NOW,
    updatedBy: overrides.updatedBy !== undefined ? overrides.updatedBy : USER_ID,
    archivedAt: overrides.archivedAt ?? null,
    archivedBy: overrides.archivedBy ?? null,
    deletedAt: overrides.deletedAt ?? null,
    deletedBy: overrides.deletedBy ?? null,
  };
}

export interface ApiMockOptions {
  theme?: 'light' | 'dark' | 'system';
  style?: 'calm' | 'vivid';
  spaces?: MockSpace[];
  entities?: MockEntity[];
  calendars?: MockCalendar[];
  taskStatuses?: MockTaskStatus[];
  taskInstances?: MockTaskInstance[];
  executionLogs?: MockExecutionLog[];
  timeLogs?: MockTimeLog[];
  links?: MockLink[];
  activity?: MockActivityEntry[];
}

export interface ApiMock {
  spaces: MockSpace[];
  patches: unknown[];
  entities: MockEntity[];
  calendars: MockCalendar[];
  taskStatuses: MockTaskStatus[];
  taskInstances: MockTaskInstance[];
  executionLogs: MockExecutionLog[];
  timeLogs: MockTimeLog[];
  links: MockLink[];
  activity: MockActivityEntry[];
}

export async function mockApi(page: Page, opts: ApiMockOptions = {}): Promise<ApiMock> {
  const me = {
    id: USER_ID,
    name: 'Alex Morgan',
    displayName: 'Alex Morgan',
    customName: null as string | null,
    email: 'alex@example.com',
    emailVerified: true,
    avatarUrl: null as string | null,
    personalSpaceId: PERSONAL,
    preferences: {
      theme: opts.theme ?? 'light',
      style: opts.style ?? 'calm',
      weekStart: 'monday' as 'monday' | 'sunday' | 'saturday',
      dateFormat: 'dmy' as 'dmy' | 'mdy' | 'iso',
      timeFormat: '24h' as '24h' | '12h',
    },
  };

  const spaces: MockSpace[] = opts.spaces
    ? [...opts.spaces]
    : [
        {
          id: PERSONAL,
          name: 'Personal',
          isPersonal: true,
          role: 'owner',
          version: 1,
          memberCount: 1,
        },
        {
          id: FAMILY,
          name: 'Family',
          isPersonal: false,
          role: 'editor',
          version: 1,
          memberCount: 4,
        },
      ];

  const calendars: MockCalendar[] = opts.calendars
    ? [...opts.calendars]
    : [
        {
          id: CAL_DEFAULT,
          spaceId: PERSONAL,
          name: 'Personal',
          color: 'cobalt',
          timezone: 'UTC',
          isDefault: true,
          position: 'a0',
          createdAt: NOW,
          createdBy: USER_ID,
          updatedAt: NOW,
          updatedBy: USER_ID,
          deletedAt: null,
          deletedBy: null,
          isVisible: true,
          colorOverride: null,
        },
      ];

  const taskStatuses: MockTaskStatus[] = opts.taskStatuses
    ? [...opts.taskStatuses]
    : [
        {
          id: STATUS_OPEN,
          spaceId: PERSONAL,
          name: 'To Do',
          category: 'open',
          color: 'slate',
          position: 'a0',
          isDefault: true,
          createdAt: NOW,
        },
        {
          id: STATUS_IN_PROGRESS,
          spaceId: PERSONAL,
          name: 'In Progress',
          category: 'in_progress',
          color: 'cobalt',
          position: 'a1',
          isDefault: false,
          createdAt: NOW,
        },
        {
          id: STATUS_DONE,
          spaceId: PERSONAL,
          name: 'Done',
          category: 'done',
          color: 'emerald',
          position: 'a2',
          isDefault: false,
          createdAt: NOW,
        },
      ];

  const entities: MockEntity[] = opts.entities ? [...opts.entities] : [];
  const taskInstances: MockTaskInstance[] = opts.taskInstances ? [...opts.taskInstances] : [];
  const executionLogs: MockExecutionLog[] = opts.executionLogs ? [...opts.executionLogs] : [];
  const timeLogs: MockTimeLog[] = opts.timeLogs ? [...opts.timeLogs] : [];
  const links: MockLink[] = opts.links ? [...opts.links] : [];
  const activity: MockActivityEntry[] = opts.activity ? [...opts.activity] : [];
  const patches: unknown[] = [];

  const statusById = (id: string) => taskStatuses.find((s) => s.id === id);

  await page.route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const path = url.pathname;

    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

    // Check Bearer token expiration so expired-session tests receive 401
    const authHeader = req.headers()['authorization'];
    if (authHeader?.startsWith('Bearer ')) {
      const tok = authHeader.slice(7);
      const parts = tok.split('.');
      if (parts.length === 3 && parts[1]) {
        try {
          const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
            exp?: number;
          };
          if (typeof payload.exp === 'number' && payload.exp <= Math.floor(Date.now() / 1000)) {
            return json(route, 401, { error: 'unauthorized' });
          }
        } catch {
          // ignore malformed mock tokens
        }
      }
    }

    // SSE live stream
    if (path === '/api/events') {
      return route.fulfill({
        status: 200,
        headers: { ...cors, 'Content-Type': 'text/event-stream' },
        body: ': connected\n\n',
      });
    }

    // User profile
    if (path === '/api/me' && method === 'GET') {
      return json(route, 200, me);
    }
    if (path === '/api/me' && method === 'PATCH') {
      const body = req.postDataJSON() as Record<string, unknown>;
      patches.push(body);
      if (typeof body.displayName === 'string') me.displayName = body.displayName;
      if (body.preferences && typeof body.preferences === 'object') {
        me.preferences = {
          ...me.preferences,
          ...(body.preferences as Partial<typeof me.preferences>),
        };
      }
      return json(route, 200, me);
    }
    if (path === '/api/me' && method === 'DELETE') {
      return route.fulfill({ status: 204, headers: cors });
    }

    // Spaces
    if (path === '/api/spaces' && method === 'GET') {
      return json(route, 200, { spaces });
    }
    if (path === '/api/spaces' && method === 'POST') {
      const body = req.postDataJSON() as { name: string };
      const created: MockSpace = {
        id: nextUuid(),
        name: body.name,
        isPersonal: false,
        role: 'owner',
        version: 1,
        memberCount: 1,
      };
      spaces.push(created);
      return json(route, 201, {
        id: created.id,
        name: created.name,
        isPersonal: created.isPersonal,
        role: created.role,
        version: created.version,
      });
    }
    if (path === '/api/spaces/deleted' && method === 'GET') {
      return json(route, 200, { spaces: [] });
    }

    // Space members & invites
    let m = path.match(/^\/api\/spaces\/([^/]+)\/members$/);
    if (m && method === 'GET') {
      if (url.searchParams.get('former') === 'true') {
        return json(route, 200, { members: [] });
      }
      return json(route, 200, {
        members: [
          {
            userId: USER_ID,
            name: me.displayName,
            email: me.email,
            avatarUrl: me.avatarUrl,
            role: 'owner',
          },
        ],
      });
    }
    m = path.match(/^\/api\/spaces\/([^/]+)\/invites$/);
    if (m && method === 'GET') {
      return json(route, 200, { items: [], invites: [] });
    }

    // Space entities: list & create
    m = path.match(/^\/api\/spaces\/([^/]+)\/entities$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      const paraRole = url.searchParams.get('paraRole');
      const parentId = url.searchParams.get('parentId');
      const isTask = url.searchParams.get('isTask');
      const hasEvent = url.searchParams.get('hasEvent');
      const includeArchived = url.searchParams.get('includeArchived') === 'true';
      let items = entities.filter(
        (e) =>
          e.spaceId === spaceId &&
          e.deletedAt === null &&
          (includeArchived || e.archivedAt === null),
      );
      if (paraRole) items = items.filter((e) => e.paraRole === paraRole);
      if (parentId === 'root') items = items.filter((e) => e.parentId === null);
      else if (parentId) items = items.filter((e) => e.parentId === parentId);
      if (isTask === 'true') items = items.filter((e) => e.isTask);
      if (isTask === 'false') items = items.filter((e) => !e.isTask);
      if (hasEvent === 'true') items = items.filter((e) => e.event !== null);
      return json(route, 200, { items, nextCursor: null });
    }
    if (m && method === 'POST') {
      const spaceId = m[1]!;
      const body = req.postDataJSON() as Record<string, unknown>;
      const isTask = Boolean(body.isTask);
      const paraRole = (body.paraRole as MockEntity['paraRole']) ?? 'inbox';
      const created = makeEntity({
        spaceId,
        title: String(body.title ?? 'Untitled'),
        description: typeof body.description === 'string' ? body.description : '',
        parentId: (body.parentId as string | null) ?? null,
        paraRole,
        isTask,
        hasDoc: Boolean(body.hasDoc),
      });
      entities.push(created);
      if (isTask) {
        const defaultStatus =
          taskStatuses.find((s) => s.spaceId === spaceId && s.isDefault) ?? taskStatuses[0]!;
        taskInstances.push({
          id: nextUuid(),
          spaceId,
          entityId: created.id,
          statusId: defaultStatus.id,
          status: defaultStatus,
          occurrenceIndex: 0,
          dueDate: null,
          completedAt: null,
          completedBy: null,
          assignees: [],
          version: 1,
          createdAt: NOW,
          updatedAt: NOW,
        });
      }
      activity.unshift({
        id: nextUuid(),
        spaceId,
        entityType: 'registry',
        entityId: created.id,
        version: 1,
        op: 'create',
        source: 'user',
        changedFields: ['title'],
        actorId: USER_ID,
        createdAt: NOW,
        restoredFrom: null,
        undidVersion: null,
        title: created.title,
        paraRole: created.paraRole,
      });
      return json(route, 201, created);
    }

    // Single entity: GET / PATCH
    m = path.match(/^\/api\/entities\/([^/]+)$/);
    if (m && method === 'GET') {
      const ent = entities.find((e) => e.id === m![1]);
      if (!ent) return json(route, 404, { error: 'not_found' });
      return json(route, 200, ent);
    }
    if (m && method === 'PATCH') {
      const ent = entities.find((e) => e.id === m![1]);
      if (!ent) return json(route, 404, { error: 'not_found' });
      const body = req.postDataJSON() as Record<string, unknown>;
      if (typeof body.title === 'string') ent.title = body.title;
      if (typeof body.description === 'string') ent.description = body.description;
      if (typeof body.paraRole === 'string') ent.paraRole = body.paraRole as MockEntity['paraRole'];
      if (typeof body.isTask === 'boolean') {
        ent.isTask = body.isTask;
        if (ent.isTask && !ent.task) {
          ent.task = {
            defaultAssigneeIds: [],
            repeatRule: null,
            repeatStart: null,
            repeatMode: 'by_schedule',
          };
        }
      }
      if (body.project && typeof body.project === 'object') {
        ent.project = {
          projectStatus: ent.project?.projectStatus ?? 'active',
          deadline: ent.project?.deadline ?? null,
          ...(body.project as Partial<NonNullable<MockEntity['project']>>),
        };
      }
      ent.version += 1;
      ent.updatedAt = NOW;
      return json(route, 200, ent);
    }

    // Entity actions: move, archive, unarchive, delete, restore, delete-forever
    m = path.match(
      /^\/api\/entities\/([^/]+)\/(move|archive|unarchive|delete|restore|delete-forever)$/,
    );
    if (m) {
      const ent = entities.find((e) => e.id === m![1]);
      if (!ent) return json(route, 404, { error: 'not_found' });
      const action = m[2]!;
      if (action === 'move' && method === 'POST') {
        const body = req.postDataJSON() as {
          parentId?: string | null;
          paraRole?: MockEntity['paraRole'];
        };
        if (body.parentId !== undefined) ent.parentId = body.parentId;
        if (body.paraRole !== undefined) ent.paraRole = body.paraRole;
        ent.version += 1;
        return json(route, 200, ent);
      }
      if (action === 'archive' && method === 'POST') {
        ent.archivedAt = NOW;
        ent.archivedBy = USER_ID;
        ent.version += 1;
        return json(route, 200, ent);
      }
      if (action === 'unarchive' && method === 'POST') {
        ent.archivedAt = null;
        ent.archivedBy = null;
        ent.version += 1;
        return json(route, 200, ent);
      }
      if (action === 'delete' && method === 'POST') {
        ent.deletedAt = NOW;
        ent.deletedBy = USER_ID;
        ent.version += 1;
        return json(route, 200, ent);
      }
      if (action === 'restore' && method === 'POST') {
        ent.deletedAt = null;
        ent.deletedBy = null;
        ent.version += 1;
        return json(route, 200, ent);
      }
      if (action === 'delete-forever' && method === 'DELETE') {
        const idx = entities.indexOf(ent);
        if (idx >= 0) entities.splice(idx, 1);
        return route.fulfill({ status: 204, headers: cors });
      }
    }

    // Entity revisions
    m = path.match(/^\/api\/entities\/([^/]+)\/revisions$/);
    if (m && method === 'GET') {
      return json(route, 200, { items: [], nextCursor: null });
    }

    // Calendars CRUD
    m = path.match(/^\/api\/spaces\/([^/]+)\/calendars$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      return json(route, 200, {
        calendars: calendars.filter((c) => c.spaceId === spaceId && c.deletedAt === null),
      });
    }
    if (m && method === 'POST') {
      const spaceId = m[1]!;
      const body = req.postDataJSON() as {
        name: string;
        color?: string;
        timezone?: string;
        isDefault?: boolean;
      };
      const created: MockCalendar = {
        id: nextUuid(),
        spaceId,
        name: body.name,
        color: body.color ?? 'blue',
        timezone: body.timezone ?? 'UTC',
        isDefault: body.isDefault ?? false,
        position: `a${calendars.length}`,
        createdAt: NOW,
        createdBy: USER_ID,
        updatedAt: NOW,
        updatedBy: USER_ID,
        deletedAt: null,
        deletedBy: null,
        isVisible: true,
        colorOverride: null,
      };
      calendars.push(created);
      return json(route, 201, created);
    }
    m = path.match(/^\/api\/calendars\/([^/]+)$/);
    if (m && method === 'PATCH') {
      const cal = calendars.find((c) => c.id === m![1]);
      if (!cal) return json(route, 404, { error: 'not_found' });
      const body = req.postDataJSON() as Partial<MockCalendar>;
      if (body.name !== undefined) cal.name = body.name;
      if (body.color !== undefined) cal.color = body.color;
      if (body.isDefault !== undefined) cal.isDefault = body.isDefault;
      return json(route, 200, cal);
    }
    if (m && method === 'DELETE') {
      const idx = calendars.findIndex((c) => c.id === m![1]);
      if (idx >= 0) calendars.splice(idx, 1);
      return route.fulfill({ status: 204, headers: cors });
    }
    m = path.match(/^\/api\/calendars\/([^/]+)\/settings$/);
    if (m && method === 'PATCH') {
      const cal = calendars.find((c) => c.id === m![1]);
      if (!cal) return json(route, 404, { error: 'not_found' });
      const body = req.postDataJSON() as { isVisible?: boolean; colorOverride?: string | null };
      if (body.isVisible !== undefined) cal.isVisible = body.isVisible;
      if (body.colorOverride !== undefined) cal.colorOverride = body.colorOverride;
      return json(route, 200, {
        calendarId: cal.id,
        userId: USER_ID,
        isVisible: cal.isVisible ?? true,
        colorOverride: cal.colorOverride ?? null,
        updatedAt: NOW,
      });
    }

    // Calendar view (`GET /api/spaces/:spaceId/calendar`)
    m = path.match(/^\/api\/spaces\/([^/]+)\/calendar$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      const occurrences = entities
        .filter((e) => e.spaceId === spaceId && e.deletedAt === null && e.event !== null)
        .map((e) => ({
          entityId: e.id,
          calendarId: e.event!.calendarId,
          key: e.event!.startAt ?? NOW,
          title: e.title,
          startsAt: e.event!.startAt ?? NOW,
          endsAt: e.event!.endAt ?? '2026-06-15T11:00:00.000Z',
          allDay: e.event!.allDay,
          startDate: e.event!.startDate ?? undefined,
          endDate: e.event!.endDate ?? undefined,
          timezone: e.event!.timezone ?? 'UTC',
          recurring: Boolean(e.event!.rrule),
          modified: false,
          location: e.event!.location,
          paraRole: e.paraRole,
        }));
      const tasks = taskInstances
        .filter((ti) => ti.spaceId === spaceId && ti.dueDate !== null)
        .map((ti) => {
          const ent = entities.find((e) => e.id === ti.entityId);
          return {
            ...ti,
            status: statusById(ti.statusId),
            title: ent?.title ?? 'Task',
            paraRole: ent?.paraRole ?? 'inbox',
          };
        });
      const projects = entities
        .filter(
          (e) =>
            e.spaceId === spaceId &&
            e.deletedAt === null &&
            e.paraRole === 'project' &&
            e.project?.deadline,
        )
        .map((e) => ({
          entityId: e.id,
          title: e.title,
          deadline: e.project!.deadline!,
          projectStatus: e.project!.projectStatus,
        }));
      return json(route, 200, { occurrences, tasks, projects });
    }

    // Agenda (`GET /api/spaces/:spaceId/agenda`)
    m = path.match(/^\/api\/spaces\/([^/]+)\/agenda$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      const todayItems: unknown[] = [];
      const tomorrowItems: unknown[] = [];
      const overdueItems: unknown[] = [];

      for (const ti of taskInstances.filter((t) => t.spaceId === spaceId)) {
        const ent = entities.find((e) => e.id === ti.entityId && e.deletedAt === null);
        if (!ent) continue;
        const st = statusById(ti.statusId) ?? taskStatuses[0]!;
        const item = {
          kind: 'task' as const,
          entityId: ent.id,
          instanceId: ti.id,
          title: ent.title,
          status: st,
          dueDate: ti.dueDate,
          completedAt: ti.completedAt,
          completedBy: ti.completedBy,
          isRoutine: Boolean(ent.task?.repeatRule),
          assignees: [],
          version: ti.version,
          paraRole: ent.paraRole,
          links: [],
        };
        if (ti.dueDate && ti.dueDate < TODAY && st.category !== 'done') overdueItems.push(item);
        else if (ti.dueDate === TODAY) todayItems.push(item);
        else if (ti.dueDate === TOMORROW) tomorrowItems.push(item);
      }

      for (const ent of entities.filter(
        (e) => e.spaceId === spaceId && e.deletedAt === null && e.event !== null,
      )) {
        todayItems.push({
          kind: 'event' as const,
          entityId: ent.id,
          calendarId: ent.event!.calendarId,
          key: ent.event!.startAt ?? NOW,
          title: ent.title,
          startsAt: ent.event!.startAt ?? NOW,
          endsAt: ent.event!.endAt ?? '2026-06-15T11:00:00.000Z',
          allDay: ent.event!.allDay,
          timezone: ent.event!.timezone ?? 'UTC',
          recurring: Boolean(ent.event!.rrule),
          modified: false,
          location: ent.event!.location,
          dayIndex: 1,
          dayCount: 1,
          paraRole: ent.paraRole,
          links: [],
        });
      }

      return json(route, 200, {
        todayDate: TODAY,
        tomorrowDate: TOMORROW,
        overdue: overdueItems,
        overdueTotal: overdueItems.length,
        today: todayItems,
        tomorrow: tomorrowItems,
        truncated: { today: false, tomorrow: false },
      });
    }

    // Task statuses
    m = path.match(/^\/api\/spaces\/([^/]+)\/task-statuses$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      return json(route, 200, {
        statuses: taskStatuses.filter((s) => s.spaceId === spaceId),
      });
    }
    if (m && method === 'POST') {
      const spaceId = m[1]!;
      const body = req.postDataJSON() as {
        name: string;
        category: MockTaskStatus['category'];
        color?: string;
        isDefault?: boolean;
      };
      const created: MockTaskStatus = {
        id: nextUuid(),
        spaceId,
        name: body.name,
        category: body.category,
        color: body.color ?? 'slate',
        position: `a${taskStatuses.length}`,
        isDefault: body.isDefault ?? false,
        createdAt: NOW,
      };
      taskStatuses.push(created);
      return json(route, 201, created);
    }
    m = path.match(/^\/api\/task-statuses\/([^/]+)$/);
    if (m && method === 'PATCH') {
      const st = taskStatuses.find((s) => s.id === m![1]);
      if (!st) return json(route, 404, { error: 'not_found' });
      const body = req.postDataJSON() as Partial<MockTaskStatus>;
      if (body.name !== undefined) st.name = body.name;
      if (body.category !== undefined) st.category = body.category;
      if (body.color !== undefined) st.color = body.color;
      if (body.isDefault !== undefined) st.isDefault = body.isDefault;
      return json(route, 200, st);
    }
    if (m && method === 'DELETE') {
      const idx = taskStatuses.findIndex((s) => s.id === m![1]);
      if (idx >= 0) taskStatuses.splice(idx, 1);
      return route.fulfill({ status: 204, headers: cors });
    }

    // Task instances
    m = path.match(/^\/api\/spaces\/([^/]+)\/task-instances$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      const includeDone = url.searchParams.get('includeDone') === 'true';
      const items = taskInstances
        .filter((ti) => {
          if (ti.spaceId !== spaceId) return false;
          const st = statusById(ti.statusId);
          if (!includeDone && (st?.category === 'done' || st?.category === 'skipped')) return false;
          return true;
        })
        .map((ti) => ({ ...ti, status: statusById(ti.statusId) }));
      return json(route, 200, { items, nextCursor: null });
    }
    m = path.match(/^\/api\/entities\/([^/]+)\/instances$/);
    if (m && method === 'GET') {
      const entityId = m[1]!;
      const items = taskInstances
        .filter((ti) => ti.entityId === entityId)
        .map((ti) => ({ ...ti, status: statusById(ti.statusId) }));
      return json(route, 200, { items, nextCursor: null });
    }
    m = path.match(/^\/api\/task-instances\/([^/]+)$/);
    if (m && method === 'PATCH') {
      const ti = taskInstances.find((t) => t.id === m![1]);
      if (!ti) return json(route, 404, { error: 'not_found' });
      const body = req.postDataJSON() as {
        statusId?: string;
        dueDate?: string | null;
        assignees?: string[];
      };
      if (body.statusId !== undefined) ti.statusId = body.statusId;
      if (body.dueDate !== undefined) ti.dueDate = body.dueDate;
      if (body.assignees !== undefined) ti.assignees = body.assignees;
      ti.version += 1;
      ti.updatedAt = NOW;
      return json(route, 200, { ...ti, status: statusById(ti.statusId) });
    }
    m = path.match(/^\/api\/task-instances\/([^/]+)\/(complete|undo)$/);
    if (m && method === 'POST') {
      const ti = taskInstances.find((t) => t.id === m![1]);
      if (!ti) return json(route, 404, { error: 'not_found' });
      const action = m[2]!;
      const prevStatusId = ti.statusId;
      if (action === 'complete') {
        const done =
          taskStatuses.find((s) => s.spaceId === ti.spaceId && s.category === 'done') ??
          taskStatuses[0]!;
        ti.statusId = done.id;
        ti.completedAt = NOW;
        ti.completedBy = USER_ID;
      } else {
        const open =
          taskStatuses.find((s) => s.spaceId === ti.spaceId && s.category === 'open') ??
          taskStatuses[0]!;
        ti.statusId = open.id;
        ti.completedAt = null;
        ti.completedBy = null;
      }
      ti.version += 1;
      ti.updatedAt = NOW;
      executionLogs.unshift({
        id: nextUuid(),
        spaceId: ti.spaceId,
        entityId: ti.entityId,
        instanceId: ti.id,
        fromStatusId: prevStatusId,
        toStatusId: ti.statusId,
        changedBy: USER_ID,
        changedAt: NOW,
        note: null,
      });
      return json(route, 200, { ...ti, status: statusById(ti.statusId) });
    }

    // Task execution logs & time logs
    m = path.match(/^\/api\/spaces\/([^/]+)\/task-logs$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      return json(route, 200, {
        items: executionLogs.filter((l) => l.spaceId === spaceId),
        nextCursor: null,
      });
    }
    m = path.match(/^\/api\/entities\/([^/]+)\/execution-logs$/);
    if (m && method === 'GET') {
      return json(route, 200, {
        items: executionLogs.filter((l) => l.entityId === m![1]),
        nextCursor: null,
      });
    }
    m = path.match(/^\/api\/entities\/([^/]+)\/time-logs$/);
    if (m && method === 'GET') {
      return json(route, 200, {
        items: timeLogs.filter((l) => l.entityId === m![1]),
        nextCursor: null,
      });
    }
    if (m && method === 'POST') {
      const entityId = m[1]!;
      const ent = entities.find((e) => e.id === entityId);
      const body = req.postDataJSON() as {
        startedAt: string;
        endedAt: string;
        note?: string | null;
      };
      const durationSeconds = Math.max(
        0,
        Math.round((Date.parse(body.endedAt) - Date.parse(body.startedAt)) / 1000),
      );
      const created: MockTimeLog = {
        id: nextUuid(),
        spaceId: ent?.spaceId ?? PERSONAL,
        entityId,
        instanceId: null,
        eventEntityId: null,
        userId: USER_ID,
        startedAt: body.startedAt,
        endedAt: body.endedAt,
        durationSeconds,
        note: body.note ?? null,
        createdAt: NOW,
      };
      timeLogs.push(created);
      return json(route, 201, created);
    }

    // Links
    m = path.match(/^\/api\/entities\/([^/]+)\/links$/);
    if (m && method === 'GET') {
      const id = m[1]!;
      return json(route, 200, {
        links: links.filter((l) => l.sourceId === id || l.targetId === id),
      });
    }
    if (path === '/api/links' && method === 'POST') {
      const body = req.postDataJSON() as { sourceId: string; targetId: string };
      const ent = entities.find((e) => e.id === body.sourceId);
      const created: MockLink = {
        id: nextUuid(),
        spaceId: ent?.spaceId ?? PERSONAL,
        sourceId: body.sourceId,
        targetId: body.targetId,
        position: `a${links.length}`,
        createdBy: USER_ID,
        createdAt: NOW,
      };
      links.push(created);
      return json(route, 201, created);
    }
    m = path.match(/^\/api\/links\/([^/]+)$/);
    if (m && method === 'DELETE') {
      const idx = links.findIndex((l) => l.id === m![1]);
      if (idx >= 0) links.splice(idx, 1);
      return route.fulfill({ status: 204, headers: cors });
    }

    // Search
    if (path === '/api/search' && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const spaceId = url.searchParams.get('spaceId');
      const items = entities
        .filter((e) => {
          if (e.deletedAt !== null) return false;
          if (spaceId && e.spaceId !== spaceId) return false;
          return (
            e.title.toLowerCase().includes(q) ||
            e.description.toLowerCase().includes(q) ||
            (e.contentText ?? '').toLowerCase().includes(q)
          );
        })
        .map((e) => ({
          id: e.id,
          spaceId: e.spaceId,
          parentId: e.parentId,
          paraRole: e.paraRole,
          title: e.title,
          snippet: e.description || e.contentText || null,
          isTask: e.isTask,
          hasEvent: e.event !== null,
          hasDoc: e.hasDoc,
          archivedAt: e.archivedAt,
          updatedAt: e.updatedAt,
        }));
      return json(route, 200, { items, nextCursor: null });
    }

    // Activity
    m = path.match(/^\/api\/spaces\/([^/]+)\/activity$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      return json(route, 200, {
        items: activity.filter((a) => a.spaceId === spaceId),
        nextCursor: null,
      });
    }

    // Archive
    m = path.match(/^\/api\/spaces\/([^/]+)\/archive$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      return json(route, 200, {
        items: entities.filter(
          (e) => e.spaceId === spaceId && e.deletedAt === null && e.archivedAt !== null,
        ),
        nextCursor: null,
      });
    }

    // Trash
    m = path.match(/^\/api\/spaces\/([^/]+)\/trash$/);
    if (m && method === 'GET') {
      const spaceId = m[1]!;
      return json(route, 200, {
        items: entities.filter((e) => e.spaceId === spaceId && e.deletedAt !== null),
        nextCursor: null,
      });
    }
    m = path.match(/^\/api\/spaces\/([^/]+)\/trash\/empty$/);
    if (m && method === 'POST') {
      const spaceId = m[1]!;
      let deletedCount = 0;
      for (let i = entities.length - 1; i >= 0; i -= 1) {
        if (entities[i]!.spaceId === spaceId && entities[i]!.deletedAt !== null) {
          entities.splice(i, 1);
          deletedCount += 1;
        }
      }
      return json(route, 200, { deletedCount });
    }

    // Resolve items
    if (path === '/api/items/resolve' && method === 'POST') {
      const body = req.postDataJSON() as { ids: string[] };
      const items: Record<string, unknown> = {};
      for (const id of body.ids) {
        const ent = entities.find((e) => e.id === id);
        if (ent) {
          items[id] = {
            id: ent.id,
            spaceId: ent.spaceId,
            paraRole: ent.paraRole,
            title: ent.title,
            isTask: ent.isTask,
            hasEvent: ent.event !== null,
            archivedAt: ent.archivedAt,
            deletedAt: ent.deletedAt,
          };
        }
      }
      return json(route, 200, { items });
    }

    return json(route, 404, { error: 'not_found' });
  });

  return {
    spaces,
    patches,
    entities,
    calendars,
    taskStatuses,
    taskInstances,
    executionLogs,
    timeLogs,
    links,
    activity,
  };
}
