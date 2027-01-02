import {
  ApiError,
  type Calendar,
  type CreateInviteResponse,
  type FormerMember,
  type Invite,
  type InviteRole,
  type Member,
  type SpaceRole,
  type TaskStatus,
  type TaskStatusCategory,
} from '@organizer/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Calendar as CalendarIcon,
  Check,
  Copy,
  MailPlus,
  Plus,
  Star,
  Trash2,
  UserMinus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  useCalendars,
  useCreateCalendar,
  useDeleteCalendar,
  useUpdateCalendar,
} from '../api/calendars.ts';
import { useApi } from '../api/context.tsx';
import { spacesKey, useMe, useSpaces } from '../api/hooks.ts';
import {
  useCreateTaskStatus,
  useDeleteTaskStatus,
  useTaskStatuses,
  useUpdateTaskStatus,
} from '../api/tasks.ts';
import { Page } from '../components/Page.tsx';
import { Button, IconButton } from '../components/ui/button.tsx';
import { CalendarDot, type CalendarColorName } from '../components/ui/calendar-dot.tsx';
import { ConfirmDialog } from '../components/ui/confirm.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { TextInput } from '../components/ui/field.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { Select } from '../components/ui/select.tsx';
import { StatusPill } from '../components/ui/status-pill.tsx';
import { formatDateTime } from '../lib/dates.ts';
import { useDocumentTitle } from '../lib/document-title.ts';
import { showToast, showUpdateFailed, TOAST_MS } from '../lib/toast.ts';

const COLOR_OPTIONS: { value: CalendarColorName; label: string }[] = [
  { value: 'cobalt', label: 'Cobalt' },
  { value: 'rose', label: 'Rose' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'amber', label: 'Amber' },
  { value: 'plum', label: 'Plum' },
  { value: 'teal', label: 'Teal' },
  { value: 'slate', label: 'Slate' },
];

const ROLE_OPTIONS: { value: SpaceRole; label: string }[] = [
  { value: 'owner', label: 'Owner' },
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

const INVITE_ROLE_OPTIONS: { value: InviteRole; label: string }[] = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

const STATUS_CATEGORIES: { key: TaskStatusCategory; label: string }[] = [
  { key: 'open', label: 'Open' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'done', label: 'Done' },
  { key: 'skipped', label: 'Skipped' },
];

function statusDeleteErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'last_in_category' || err.status === 422) {
      return 'Each category must keep at least one status.';
    }
    if (err.code === 'in_use' || err.status === 409) {
      return 'This status is currently used by tasks and cannot be deleted.';
    }
  }
  return 'Couldn’t delete status. Try again.';
}

export function SpaceSettingsPage() {
  useDocumentTitle('Space settings');
  const { spaceId = '' } = useParams();
  const navigate = useNavigate();
  const api = useApi();
  const qc = useQueryClient();
  const me = useMe();
  const spaces = useSpaces();

  const space = spaces.data?.find((s) => s.id === spaceId);
  const role = space?.role;
  const isOwner = role === 'owner';
  const canEdit = role === 'owner' || role === 'editor';

  // ── Space name ─────────────────────────────────────────────────────────────
  const [draftSpaceName, setDraftSpaceName] = useState<string | null>(null);
  const spaceName = draftSpaceName ?? space?.name ?? '';

  const renameSpace = useMutation({
    mutationFn: (name: string) =>
      api.request('PATCH', `/api/spaces/${spaceId}`, {
        body: { name, baseVersion: space?.version ?? 1 },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: spacesKey });
      showToast('Space name updated', { duration: TOAST_MS });
    },
    onError: () => showUpdateFailed(),
  });

  // ── Members, former members, invites ───────────────────────────────────────
  const membersQuery = useQuery({
    queryKey: ['space', spaceId, 'members'],
    queryFn: () =>
      api
        .request<{ members: Member[] }>('GET', `/api/spaces/${spaceId}/members`)
        .then((r) => r.members),
    enabled: Boolean(spaceId),
  });

  const formerMembersQuery = useQuery({
    queryKey: ['space', spaceId, 'former-members'],
    queryFn: () =>
      api
        .request<{ members: FormerMember[] }>('GET', `/api/spaces/${spaceId}/members?former=true`)
        .then((r) => r.members),
    enabled: Boolean(spaceId),
  });

  const invitesQuery = useQuery({
    queryKey: ['space', spaceId, 'invites'],
    queryFn: () =>
      api
        .request<{ items: Invite[] }>('GET', `/api/spaces/${spaceId}/invites`)
        .then((r) => r.items),
    enabled: Boolean(spaceId) && isOwner,
  });

  const updateMemberRole = useMutation({
    mutationFn: ({ userId, nextRole }: { userId: string; nextRole: SpaceRole }) =>
      api.request('PATCH', `/api/spaces/${spaceId}/members/${userId}`, {
        body: { role: nextRole },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['space', spaceId, 'members'] });
      showToast('Member role updated', { duration: TOAST_MS });
    },
    onError: () => showUpdateFailed(),
  });

  const [removingMember, setRemovingMember] = useState<Member | null>(null);
  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      api.request<void>('DELETE', `/api/spaces/${spaceId}/members/${userId}`),
    onSuccess: () => {
      setRemovingMember(null);
      void qc.invalidateQueries({ queryKey: ['space', spaceId, 'members'] });
      void qc.invalidateQueries({ queryKey: ['space', spaceId, 'former-members'] });
      showToast('Member removed', { duration: TOAST_MS });
    },
    onError: () => showUpdateFailed(),
  });

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('editor');
  const [createdInvite, setCreatedInvite] = useState<CreateInviteResponse | null>(null);

  const createInvite = useMutation({
    mutationFn: () =>
      api.request<CreateInviteResponse>('POST', `/api/spaces/${spaceId}/invites`, {
        body: { email: inviteEmail.trim(), role: inviteRole },
      }),
    onSuccess: (res) => {
      setCreatedInvite(res);
      setInviteEmail('');
      void qc.invalidateQueries({ queryKey: ['space', spaceId, 'invites'] });
      showToast(`Invite created for ${res.email}`, { duration: TOAST_MS });
    },
    onError: () => showUpdateFailed(),
  });

  const revokeInvite = useMutation({
    mutationFn: (inviteId: string) =>
      api.request<void>('DELETE', `/api/spaces/${spaceId}/invites/${inviteId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['space', spaceId, 'invites'] });
      showToast('Invite revoked', { duration: TOAST_MS });
    },
    onError: () => showUpdateFailed(),
  });

  // ── Leave / Delete space ───────────────────────────────────────────────────
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDeleteSpace, setConfirmDeleteSpace] = useState(false);

  const leaveSpace = useMutation({
    mutationFn: () => api.request<void>('POST', `/api/spaces/${spaceId}/leave`),
    onSuccess: () => {
      setConfirmLeave(false);
      void qc.invalidateQueries({ queryKey: spacesKey });
      showToast('Left space', { duration: TOAST_MS });
      void navigate('/');
    },
    onError: () => showUpdateFailed(),
  });

  const deleteSpace = useMutation({
    mutationFn: () => api.request<void>('DELETE', `/api/spaces/${spaceId}`),
    onSuccess: () => {
      setConfirmDeleteSpace(false);
      void qc.invalidateQueries({ queryKey: spacesKey });
      showToast('Space moved to Deleted spaces', { duration: TOAST_MS });
      void navigate('/');
    },
    onError: () => showUpdateFailed(),
  });

  // ── Calendars management ───────────────────────────────────────────────────
  const calendarsQuery = useCalendars(spaceId);
  const createCalendar = useCreateCalendar(spaceId);
  const updateCalendar = useUpdateCalendar(spaceId);
  const deleteCalendar = useDeleteCalendar(spaceId);

  const activeCalendars = useMemo(
    () => (calendarsQuery.data?.calendars ?? []).filter((c) => c.deletedAt === null),
    [calendarsQuery.data],
  );

  const [newCalName, setNewCalName] = useState('');
  const [newCalColor, setNewCalColor] = useState<CalendarColorName>('cobalt');
  const [editingCalId, setEditingCalId] = useState<string | null>(null);
  const [editingCalName, setEditingCalName] = useState('');
  const [deletingCalendar, setDeletingCalendar] = useState<Calendar | null>(null);

  // ── Task Statuses management ───────────────────────────────────────────────
  const statusesQuery = useTaskStatuses(spaceId);
  const createStatus = useCreateTaskStatus(spaceId);
  const updateStatus = useUpdateTaskStatus(spaceId);
  const deleteStatus = useDeleteTaskStatus(spaceId);

  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusCategory, setNewStatusCategory] = useState<TaskStatusCategory>('open');
  const [newStatusColor, setNewStatusColor] = useState<CalendarColorName>('cobalt');
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [editingStatusName, setEditingStatusName] = useState('');
  const [deletingStatus, setDeletingStatus] = useState<TaskStatus | null>(null);
  const [statusDeleteError, setStatusDeleteError] = useState<string | null>(null);

  const statusesByCategory = useMemo(() => {
    const map = new Map<TaskStatusCategory, TaskStatus[]>();
    for (const c of STATUS_CATEGORIES) map.set(c.key, []);
    const all = [...(statusesQuery.data?.statuses ?? [])].sort((a, b) =>
      a.position.localeCompare(b.position),
    );
    for (const s of all) map.get(s.category)?.push(s);
    return map;
  }, [statusesQuery.data]);

  const reorderStatus = (list: TaskStatus[], index: number, delta: -1 | 1) => {
    const target = list[index];
    const swap = list[index + delta];
    if (!target || !swap) return;
    updateStatus.mutate(
      { id: target.id, body: { position: swap.position } },
      {
        onSuccess: () => {
          updateStatus.mutate({ id: swap.id, body: { position: target.position } });
        },
        onError: () => showUpdateFailed(),
      },
    );
  };

  return (
    <Page width="wide">
      <PageHeader
        title="Space settings"
        subtitle={
          space
            ? `${space.name} · ${space.isPersonal ? 'Personal space' : 'Shared space'}`
            : undefined
        }
      />

      <div className="flex max-w-[760px] flex-col gap-8 pb-12">
        {/* ── Space Name ──────────────────────────────────────────────────── */}
        <section
          aria-labelledby="space-general-heading"
          className="rounded-xl border border-border-card bg-surface-raised p-5"
        >
          <h2
            id="space-general-heading"
            className="font-heading text-base font-semibold text-heading"
          >
            General
          </h2>
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!isOwner || !spaceName.trim()) return;
              renameSpace.mutate(spaceName.trim());
            }}
          >
            <div className="min-w-0 flex-1">
              <label
                htmlFor="space-name-input"
                className="mb-1 block text-xs font-medium text-muted"
              >
                Space name
              </label>
              <TextInput
                id="space-name-input"
                value={spaceName}
                disabled={!isOwner}
                onChange={(e) => setDraftSpaceName(e.target.value)}
              />
            </div>
            {isOwner && (
              <Button
                type="submit"
                disabled={
                  renameSpace.isPending || !spaceName.trim() || spaceName.trim() === space?.name
                }
              >
                Save name
              </Button>
            )}
          </form>
        </section>

        {/* ── Calendars Management ────────────────────────────────────────── */}
        <section
          aria-labelledby="space-calendars-heading"
          className="rounded-xl border border-border-card bg-surface-raised p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="space-calendars-heading"
              className="font-heading text-base font-semibold text-heading"
            >
              Calendars
            </h2>
          </div>

          {calendarsQuery.isPending ? (
            <div className="mt-3 flex flex-col gap-2">
              <Skeleton className="h-10" />
            </div>
          ) : activeCalendars.length === 0 ? (
            <EmptyState
              icon={<CalendarIcon className="size-4" aria-hidden="true" />}
              title="No calendars"
              className="mt-3 py-6"
            />
          ) : (
            <ul aria-label="Space calendars" className="mt-3 divide-y divide-border">
              {activeCalendars.map((cal) => {
                const isEditing = editingCalId === cal.id;
                return (
                  <li key={cal.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <CalendarDot color={cal.color} size="md" />
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <form
                          className="flex items-center gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!editingCalName.trim()) return;
                            updateCalendar.mutate(
                              { id: cal.id, body: { name: editingCalName.trim() } },
                              {
                                onSuccess: () => {
                                  setEditingCalId(null);
                                  showToast('Calendar renamed', { duration: TOAST_MS });
                                },
                                onError: () => showUpdateFailed(),
                              },
                            );
                          }}
                        >
                          <TextInput
                            aria-label="Edit calendar name"
                            value={editingCalName}
                            onChange={(e) => setEditingCalName(e.target.value)}
                            className="h-8"
                          />
                          <Button type="submit" size="sm">
                            Save
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingCalId(null)}
                          >
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-ink">{cal.name}</span>
                          {cal.isDefault && (
                            <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-on-primary-soft">
                              Default
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {canEdit && !isEditing && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="w-28">
                          <Select
                            aria-label={`Color for ${cal.name}`}
                            value={cal.color}
                            options={COLOR_OPTIONS}
                            onValueChange={(color) =>
                              updateCalendar.mutate(
                                { id: cal.id, body: { color } },
                                { onError: () => showUpdateFailed() },
                              )
                            }
                          />
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingCalId(cal.id);
                            setEditingCalName(cal.name);
                          }}
                        >
                          Rename
                        </Button>
                        {!cal.isDefault && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              updateCalendar.mutate(
                                { id: cal.id, body: { isDefault: true } },
                                {
                                  onSuccess: () =>
                                    showToast(`“${cal.name}” set as default calendar`, {
                                      duration: TOAST_MS,
                                    }),
                                  onError: () => showUpdateFailed(),
                                },
                              )
                            }
                          >
                            <Star className="size-3.5" aria-hidden="true" />
                            Set default
                          </Button>
                        )}
                        <IconButton
                          aria-label={`Delete calendar ${cal.name}`}
                          disabled={cal.isDefault}
                          onClick={() => setDeletingCalendar(cal)}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </IconButton>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {canEdit && (
            <form
              className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newCalName.trim()) return;
                createCalendar.mutate(
                  { name: newCalName.trim(), color: newCalColor },
                  {
                    onSuccess: (cal) => {
                      setNewCalName('');
                      showToast(`Created calendar “${cal.name}”`, { duration: TOAST_MS });
                    },
                    onError: () => showUpdateFailed(),
                  },
                );
              }}
            >
              <div className="min-w-0 flex-1">
                <label htmlFor="new-cal-name" className="mb-1 block text-xs font-medium text-muted">
                  New calendar
                </label>
                <TextInput
                  id="new-cal-name"
                  placeholder="Calendar name"
                  value={newCalName}
                  onChange={(e) => setNewCalName(e.target.value)}
                />
              </div>
              <div className="w-32">
                <Select
                  aria-label="New calendar color"
                  value={newCalColor}
                  options={COLOR_OPTIONS}
                  onValueChange={(v) => setNewCalColor(v as CalendarColorName)}
                />
              </div>
              <Button type="submit" disabled={createCalendar.isPending || !newCalName.trim()}>
                <Plus className="size-4" aria-hidden="true" />
                Add calendar
              </Button>
            </form>
          )}
        </section>

        {/* ── Task Statuses Management ────────────────────────────────────── */}
        <section
          aria-labelledby="space-statuses-heading"
          className="rounded-xl border border-border-card bg-surface-raised p-5"
        >
          <h2
            id="space-statuses-heading"
            className="font-heading text-base font-semibold text-heading"
          >
            Task statuses
          </h2>
          <p className="mt-1 text-xs text-muted">
            Grouped by workflow category. Each category must keep at least one status.
          </p>

          {statusesQuery.isPending ? (
            <div className="mt-3 flex flex-col gap-2">
              <Skeleton className="h-10" />
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-5">
              {STATUS_CATEGORIES.map(({ key, label }) => {
                const list = statusesByCategory.get(key) ?? [];
                return (
                  <div key={key}>
                    <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                      {label} ({list.length})
                    </h3>
                    <ul
                      aria-label={`${label} statuses`}
                      className="divide-y divide-border rounded-lg border border-border"
                    >
                      {list.map((st, idx) => {
                        const isLastInCategory = list.length <= 1;
                        const isEditing = editingStatusId === st.id;
                        return (
                          <li key={st.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                            <StatusPill category={st.category} label={st.name} size="sm" />
                            <div className="min-w-0 flex-1">
                              {isEditing ? (
                                <form
                                  className="flex items-center gap-2"
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    if (!editingStatusName.trim()) return;
                                    updateStatus.mutate(
                                      { id: st.id, body: { name: editingStatusName.trim() } },
                                      {
                                        onSuccess: () => {
                                          setEditingStatusId(null);
                                          showToast('Status renamed', { duration: TOAST_MS });
                                        },
                                        onError: () => showUpdateFailed(),
                                      },
                                    );
                                  }}
                                >
                                  <TextInput
                                    aria-label="Edit status name"
                                    value={editingStatusName}
                                    onChange={(e) => setEditingStatusName(e.target.value)}
                                    className="h-8"
                                  />
                                  <Button type="submit" size="sm">
                                    Save
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditingStatusId(null)}
                                  >
                                    Cancel
                                  </Button>
                                </form>
                              ) : (
                                <div className="flex items-center gap-2">
                                  {st.isDefault && (
                                    <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-on-primary-soft">
                                      Default
                                    </span>
                                  )}
                                  {isLastInCategory && (
                                    <span className="text-[11px] text-muted">Last in category</span>
                                  )}
                                </div>
                              )}
                            </div>

                            {canEdit && !isEditing && (
                              <div className="flex flex-wrap items-center gap-1">
                                <div className="w-24">
                                  <Select
                                    aria-label={`Color for ${st.name}`}
                                    value={st.color}
                                    options={COLOR_OPTIONS}
                                    onValueChange={(color) =>
                                      updateStatus.mutate(
                                        { id: st.id, body: { color } },
                                        { onError: () => showUpdateFailed() },
                                      )
                                    }
                                  />
                                </div>
                                <IconButton
                                  aria-label={`Move ${st.name} up`}
                                  disabled={idx === 0 || updateStatus.isPending}
                                  onClick={() => reorderStatus(list, idx, -1)}
                                >
                                  <ArrowUp className="size-3.5" aria-hidden="true" />
                                </IconButton>
                                <IconButton
                                  aria-label={`Move ${st.name} down`}
                                  disabled={idx === list.length - 1 || updateStatus.isPending}
                                  onClick={() => reorderStatus(list, idx, 1)}
                                >
                                  <ArrowDown className="size-3.5" aria-hidden="true" />
                                </IconButton>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setEditingStatusId(st.id);
                                    setEditingStatusName(st.name);
                                  }}
                                >
                                  Rename
                                </Button>
                                {!st.isDefault && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      updateStatus.mutate(
                                        { id: st.id, body: { isDefault: true } },
                                        {
                                          onSuccess: () =>
                                            showToast(`“${st.name}” set as default status`, {
                                              duration: TOAST_MS,
                                            }),
                                          onError: () => showUpdateFailed(),
                                        },
                                      )
                                    }
                                  >
                                    <Check className="size-3.5" aria-hidden="true" />
                                    Set default
                                  </Button>
                                )}
                                <IconButton
                                  aria-label={`Delete status ${st.name}`}
                                  disabled={isLastInCategory}
                                  onClick={() => {
                                    setStatusDeleteError(null);
                                    setDeletingStatus(st);
                                  }}
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </IconButton>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}

          {canEdit && (
            <form
              className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newStatusName.trim()) return;
                createStatus.mutate(
                  {
                    name: newStatusName.trim(),
                    category: newStatusCategory,
                    color: newStatusColor,
                  },
                  {
                    onSuccess: (st) => {
                      setNewStatusName('');
                      showToast(`Created status “${st.name}”`, { duration: TOAST_MS });
                    },
                    onError: () => showUpdateFailed(),
                  },
                );
              }}
            >
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="new-status-name"
                  className="mb-1 block text-xs font-medium text-muted"
                >
                  New status
                </label>
                <TextInput
                  id="new-status-name"
                  placeholder="Status name"
                  value={newStatusName}
                  onChange={(e) => setNewStatusName(e.target.value)}
                />
              </div>
              <div className="w-36">
                <Select
                  aria-label="New status category"
                  value={newStatusCategory}
                  options={STATUS_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))}
                  onValueChange={(v) => setNewStatusCategory(v as TaskStatusCategory)}
                />
              </div>
              <div className="w-28">
                <Select
                  aria-label="New status color"
                  value={newStatusColor}
                  options={COLOR_OPTIONS}
                  onValueChange={(v) => setNewStatusColor(v as CalendarColorName)}
                />
              </div>
              <Button type="submit" disabled={createStatus.isPending || !newStatusName.trim()}>
                <Plus className="size-4" aria-hidden="true" />
                Add status
              </Button>
            </form>
          )}
        </section>

        {/* ── Members & Roles ─────────────────────────────────────────────── */}
        <section
          aria-labelledby="space-members-heading"
          className="rounded-xl border border-border-card bg-surface-raised p-5"
        >
          <h2
            id="space-members-heading"
            className="font-heading text-base font-semibold text-heading"
          >
            Members
          </h2>
          {membersQuery.isPending ? (
            <Skeleton className="mt-3 h-10" />
          ) : (
            <ul aria-label="Space members" className="mt-3 divide-y divide-border">
              {(membersQuery.data ?? []).map((member) => {
                const isSelf = member.userId === me.data?.id;
                return (
                  <li key={member.userId} className="flex flex-wrap items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {member.name}
                        {isSelf && <span className="ml-1.5 text-xs text-muted">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-muted">{member.email}</p>
                    </div>
                    {isOwner && !isSelf ? (
                      <div className="flex items-center gap-2">
                        <div className="w-28">
                          <Select
                            aria-label={`Role for ${member.name}`}
                            value={member.role}
                            options={ROLE_OPTIONS}
                            onValueChange={(nextRole) =>
                              updateMemberRole.mutate({
                                userId: member.userId,
                                nextRole: nextRole as SpaceRole,
                              })
                            }
                          />
                        </div>
                        <IconButton
                          aria-label={`Remove ${member.name}`}
                          onClick={() => setRemovingMember(member)}
                        >
                          <UserMinus className="size-4" aria-hidden="true" />
                        </IconButton>
                      </div>
                    ) : (
                      <span className="rounded bg-plum-soft px-2 py-0.5 text-xs font-medium text-on-plum-soft capitalize">
                        {member.role}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {(formerMembersQuery.data?.length ?? 0) > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
                Former members
              </h3>
              <ul aria-label="Former members" className="mt-2 divide-y divide-border">
                {formerMembersQuery.data!.map((fm) => (
                  <li key={fm.userId} className="flex items-center justify-between py-2 text-sm">
                    <span className="truncate text-muted">{fm.name}</span>
                    <span className="text-xs text-muted">Left {formatDateTime(fm.leftAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* ── Invites (Owner only) ────────────────────────────────────────── */}
        {isOwner && !space?.isPersonal && (
          <section
            aria-labelledby="space-invites-heading"
            className="rounded-xl border border-border-card bg-surface-raised p-5"
          >
            <h2
              id="space-invites-heading"
              className="font-heading text-base font-semibold text-heading"
            >
              Invites
            </h2>

            <form
              className="mt-3 flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!inviteEmail.trim()) return;
                createInvite.mutate();
              }}
            >
              <div className="min-w-0 flex-1">
                <label htmlFor="invite-email" className="mb-1 block text-xs font-medium text-muted">
                  Email address
                </label>
                <TextInput
                  id="invite-email"
                  type="email"
                  placeholder="teammate@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="w-28">
                <Select
                  aria-label="Invite role"
                  value={inviteRole}
                  options={INVITE_ROLE_OPTIONS}
                  onValueChange={(v) => setInviteRole(v as InviteRole)}
                />
              </div>
              <Button type="submit" disabled={createInvite.isPending || !inviteEmail.trim()}>
                <MailPlus className="size-4" aria-hidden="true" />
                Send invite
              </Button>
            </form>

            {createdInvite && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-border bg-surface p-3 text-xs">
                <span className="truncate font-mono text-ink">{createdInvite.url}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(createdInvite.url);
                    showToast('Invite link copied', { duration: TOAST_MS });
                  }}
                >
                  <Copy className="size-3.5" aria-hidden="true" />
                  Copy link
                </Button>
              </div>
            )}

            {(invitesQuery.data?.length ?? 0) > 0 && (
              <ul aria-label="Space invites" className="mt-4 divide-y divide-border">
                {invitesQuery.data!.map((inv) => (
                  <li
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-ink">{inv.email ?? 'Deleted account'}</p>
                      <p className="text-xs text-muted">
                        {inv.role} · {inv.status}
                      </p>
                    </div>
                    {inv.status === 'pending' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={revokeInvite.isPending}
                        onClick={() => revokeInvite.mutate(inv.id)}
                      >
                        Revoke
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* ── Danger zone (Leave / Delete space) ──────────────────────────── */}
        {space && !space.isPersonal && (
          <section
            aria-labelledby="space-danger-heading"
            className="rounded-xl border border-danger/40 bg-danger-soft/30 p-5"
          >
            <h2
              id="space-danger-heading"
              className="font-heading text-base font-semibold text-danger"
            >
              Danger zone
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => setConfirmLeave(true)}>
                Leave space
              </Button>
              {isOwner && (
                <Button variant="danger" onClick={() => setConfirmDeleteSpace(true)}>
                  Delete space
                </Button>
              )}
            </div>
          </section>
        )}
      </div>

      {/* ── Confirm dialogs ───────────────────────────────────────────────── */}
      <ConfirmDialog
        open={Boolean(removingMember)}
        title={`Remove ${removingMember?.name ?? ''}?`}
        description="They will lose access to this space immediately."
        confirmLabel="Remove member"
        destructive
        pending={removeMember.isPending}
        onCancel={() => setRemovingMember(null)}
        onConfirm={() => {
          if (removingMember) removeMember.mutate(removingMember.userId);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingCalendar)}
        title={`Delete calendar “${deletingCalendar?.name ?? ''}”?`}
        description="The calendar will be moved to Trash for 30 days."
        confirmLabel="Delete calendar"
        destructive
        pending={deleteCalendar.isPending}
        onCancel={() => setDeletingCalendar(null)}
        onConfirm={() => {
          if (!deletingCalendar) return;
          const target = deletingCalendar;
          deleteCalendar.mutate(target.id, {
            onSuccess: () => {
              setDeletingCalendar(null);
              showToast(`Deleted calendar “${target.name}”`, { duration: TOAST_MS });
            },
            onError: () => showUpdateFailed(),
          });
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingStatus)}
        title={`Delete status “${deletingStatus?.name ?? ''}”?`}
        description="Tasks cannot use a deleted status."
        confirmLabel="Delete status"
        destructive
        pending={deleteStatus.isPending}
        error={statusDeleteError}
        onCancel={() => {
          setDeletingStatus(null);
          setStatusDeleteError(null);
        }}
        onConfirm={() => {
          if (!deletingStatus) return;
          const target = deletingStatus;
          deleteStatus.mutate(target.id, {
            onSuccess: () => {
              setDeletingStatus(null);
              setStatusDeleteError(null);
              showToast(`Deleted status “${target.name}”`, { duration: TOAST_MS });
            },
            onError: (err) => setStatusDeleteError(statusDeleteErrorText(err)),
          });
        }}
      />

      <ConfirmDialog
        open={confirmLeave}
        title={`Leave “${space?.name ?? ''}”?`}
        description="You will lose access to all items in this space unless invited again."
        confirmLabel="Leave space"
        destructive
        pending={leaveSpace.isPending}
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => leaveSpace.mutate()}
      />

      <ConfirmDialog
        open={confirmDeleteSpace}
        title={`Delete “${space?.name ?? ''}”?`}
        description="This space will be moved to Deleted spaces for 30 days before permanent removal."
        confirmLabel="Delete space"
        destructive
        pending={deleteSpace.isPending}
        onCancel={() => setConfirmDeleteSpace(false)}
        onConfirm={() => deleteSpace.mutate()}
      />
    </Page>
  );
}
