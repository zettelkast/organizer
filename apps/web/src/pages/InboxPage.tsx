import type { ParaRole, RegistryEntity } from '@organizer/shared';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Calendar as CalendarIcon,
  CheckSquare,
  FolderInput,
  Inbox as InboxIcon,
  Link2,
  MoreHorizontal,
  Plus,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCalendars } from '../api/calendars.ts';
import { useApi } from '../api/context.tsx';
import { useCreateEntity, useEntities } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { archiveKey, entitiesKey, trashKey } from '../api/keys.ts';
import { useCreateLink } from '../api/links.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button, IconButton } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { Checkbox, TextInput } from '../components/ui/field.tsx';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { PageHeader } from './PageHeader.tsx';

const ROLE_LABELS: Record<ParaRole, string> = {
  inbox: 'Inbox',
  project: 'Projects',
  area: 'Areas',
  resource: 'Resources',
};

export function InboxPage() {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const api = useApi();
  const qc = useQueryClient();

  const spacesQuery = useSpaces();
  const isViewer = spacesQuery.data?.find((s) => s.id === spaceId)?.role === 'viewer';

  const inboxQuery = useEntities(spaceId, { paraRole: 'inbox' });
  const projectsQuery = useEntities(spaceId, { paraRole: 'project' }, { enabled: !isViewer });
  const areasQuery = useEntities(spaceId, { paraRole: 'area' }, { enabled: !isViewer });
  const calendarsQuery = useCalendars(spaceId, { enabled: !isViewer });

  const createEntity = useCreateEntity(spaceId);
  const createLink = useCreateLink();

  const [captureTitle, setCaptureTitle] = useState('');
  const [captureTask, setCaptureTask] = useState(false);
  const [captureEvent, setCaptureEvent] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchPending, setBatchPending] = useState(false);

  const selectedEntityId = searchParams.get('entity');

  const items = useMemo(() => {
    const raw = inboxQuery.data?.pages.flatMap((p) => p.items) ?? [];
    return [...raw].sort((a, b) => Date.parse(b.homeChangedAt) - Date.parse(a.homeChangedAt));
  }, [inboxQuery.data]);

  const linkTargets = useMemo(() => {
    const projects = projectsQuery.data?.pages.flatMap((p) => p.items) ?? [];
    const areas = areasQuery.data?.pages.flatMap((p) => p.items) ?? [];
    return [...projects, ...areas];
  }, [projectsQuery.data, areasQuery.data]);

  const defaultCalendar =
    calendarsQuery.data?.calendars.find((c) => c.isDefault) ?? calendarsQuery.data?.calendars[0];

  const invalidateSpace = () => {
    void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
    void qc.invalidateQueries({ queryKey: archiveKey(spaceId) });
    void qc.invalidateQueries({ queryKey: trashKey(spaceId) });
  };

  const openEntity = (id: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('entity', id);
    setSearchParams(next);
  };

  const closeEntity = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('entity');
    setSearchParams(next);
  };

  const handleCapture = async (e: FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    let raw = captureTitle.trim();
    if (!raw) return;

    let isTask = captureTask;
    let isEvent = captureEvent;

    if (raw.startsWith('t: ') || raw.startsWith('[] ')) {
      isTask = true;
      raw = raw.slice(3).trim();
    } else if (raw.startsWith('e: ')) {
      isEvent = true;
      raw = raw.slice(3).trim();
    }
    if (!raw) return;

    const today = new Date().toISOString().slice(0, 10);
    try {
      await createEntity.mutateAsync({
        title: raw,
        paraRole: 'inbox',
        ...(isTask ? { isTask: true } : {}),
        ...(isEvent && defaultCalendar
          ? {
              event: {
                calendarId: defaultCalendar.id,
                allDay: true,
                startDate: today,
                endDate: today,
              },
            }
          : {}),
      });
      setCaptureTitle('');
      setCaptureTask(false);
      setCaptureEvent(false);
    } catch {
      showUpdateFailed();
    }
  };

  const handleMove = async (entity: RegistryEntity, targetRole: ParaRole) => {
    try {
      const moved = await api.moveEntity(entity.id, {
        baseVersion: entity.version,
        paraRole: targetRole,
      });
      invalidateSpace();
      showToast(`Moved to ${ROLE_LABELS[targetRole]}`, {
        action: {
          label: 'Undo',
          onClick: () => {
            void api
              .moveEntity(moved.id, { baseVersion: moved.version, paraRole: entity.paraRole })
              .then(() => invalidateSpace())
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch {
      showUpdateFailed();
    }
  };

  const handleArchive = async (entity: RegistryEntity) => {
    try {
      const archived = await api.archiveEntity(entity.id, { baseVersion: entity.version });
      invalidateSpace();
      showToast('Archived', {
        action: {
          label: 'Undo',
          onClick: () => {
            void api
              .unarchiveEntity(archived.id, { baseVersion: archived.version })
              .then(() => invalidateSpace())
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch {
      showUpdateFailed();
    }
  };

  const handleDelete = async (entity: RegistryEntity) => {
    try {
      const deleted = await api.deleteEntity(entity.id, { baseVersion: entity.version });
      invalidateSpace();
      showToast('Moved to Trash', {
        action: {
          label: 'Undo',
          onClick: () => {
            void api
              .restoreEntity(deleted.id, { baseVersion: deleted.version })
              .then(() => invalidateSpace())
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch {
      showUpdateFailed();
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedEntities = items.filter((item) => selectedIds.has(item.id));

  const handleBatchMove = async (targetRole: ParaRole) => {
    if (selectedEntities.length === 0) return;
    setBatchPending(true);
    try {
      const moved = await Promise.all(
        selectedEntities.map((item) =>
          api.moveEntity(item.id, { baseVersion: item.version, paraRole: targetRole }),
        ),
      );
      setSelectedIds(new Set());
      setSelectMode(false);
      invalidateSpace();
      showToast(
        `Moved ${moved.length} item${moved.length === 1 ? '' : 's'} to ${ROLE_LABELS[targetRole]}`,
        {
          action: {
            label: 'Undo',
            onClick: () => {
              void Promise.all(
                moved.map((m) =>
                  api.moveEntity(m.id, { baseVersion: m.version, paraRole: 'inbox' }),
                ),
              )
                .then(() => invalidateSpace())
                .catch(() => showUpdateFailed());
            },
          },
        },
      );
    } catch {
      showUpdateFailed();
    } finally {
      setBatchPending(false);
    }
  };

  const handleBatchArchive = async () => {
    if (selectedEntities.length === 0) return;
    setBatchPending(true);
    try {
      const archived = await Promise.all(
        selectedEntities.map((item) => api.archiveEntity(item.id, { baseVersion: item.version })),
      );
      setSelectedIds(new Set());
      setSelectMode(false);
      invalidateSpace();
      showToast(`Archived ${archived.length} item${archived.length === 1 ? '' : 's'}`, {
        action: {
          label: 'Undo',
          onClick: () => {
            void Promise.all(
              archived.map((a) => api.unarchiveEntity(a.id, { baseVersion: a.version })),
            )
              .then(() => invalidateSpace())
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch {
      showUpdateFailed();
    } finally {
      setBatchPending(false);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedEntities.length === 0) return;
    setBatchPending(true);
    try {
      const deleted = await Promise.all(
        selectedEntities.map((item) => api.deleteEntity(item.id, { baseVersion: item.version })),
      );
      setSelectedIds(new Set());
      setSelectMode(false);
      invalidateSpace();
      showToast(`Moved ${deleted.length} item${deleted.length === 1 ? '' : 's'} to Trash`, {
        action: {
          label: 'Undo',
          onClick: () => {
            void Promise.all(
              deleted.map((d) => api.restoreEntity(d.id, { baseVersion: d.version })),
            )
              .then(() => invalidateSpace())
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch {
      showUpdateFailed();
    } finally {
      setBatchPending(false);
    }
  };

  return (
    <Page width="wide">
      <PageHeader
        title="Inbox"
        subtitle="Capture quickly and file into Projects, Areas, or Resources."
        actions={
          !isViewer && items.length > 0 ? (
            <Button
              type="button"
              variant={selectMode ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => {
                setSelectMode((m) => !m);
                setSelectedIds(new Set());
              }}
            >
              {selectMode ? 'Done' : 'Select'}
            </Button>
          ) : undefined
        }
      />

      {!isViewer && (
        <form
          onSubmit={(e) => void handleCapture(e)}
          aria-label="Quick capture"
          className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-border-card bg-surface-raised p-3"
        >
          <TextInput
            aria-label="Capture to Inbox"
            placeholder="Capture a note, task (t: …), or event (e: …)…"
            value={captureTitle}
            onChange={(e) => setCaptureTitle(e.target.value)}
            className="min-w-48 flex-1"
          />
          <Button
            type="button"
            variant={captureTask ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={captureTask}
            onClick={() => setCaptureTask((v) => !v)}
          >
            <CheckSquare className="size-3.5" aria-hidden="true" />
            <span>Task</span>
          </Button>
          <Button
            type="button"
            variant={captureEvent ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={captureEvent}
            onClick={() => setCaptureEvent((v) => !v)}
          >
            <CalendarIcon className="size-3.5" aria-hidden="true" />
            <span>Event</span>
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={createEntity.isPending || !captureTitle.trim()}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Add</span>
          </Button>
        </form>
      )}

      {inboxQuery.isPending ? (
        <div role="status" className="flex flex-col gap-2" aria-label="Loading inbox">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<InboxIcon className="size-5" aria-hidden="true" />}
          title="Inbox is clear"
          description={
            isViewer
              ? 'Nothing is waiting to be filed in this space.'
              : 'Capture anything above and file it when you are ready.'
          }
        />
      ) : (
        <div className="flex flex-col divide-y divide-border/60 rounded-xl border border-border-card bg-surface-raised">
          {items.map((item) => {
            const checked = selectedIds.has(item.id);
            return (
              <EntityRow
                key={item.id}
                selected={checked}
                icon={
                  selectMode && !isViewer ? (
                    <Checkbox
                      aria-label={`Select ${item.title}`}
                      checked={checked}
                      onChange={() => toggleSelect(item.id)}
                    />
                  ) : item.isTask ? (
                    <CheckSquare className="size-4 text-primary" aria-hidden="true" />
                  ) : item.event ? (
                    <CalendarIcon className="size-4 text-primary" aria-hidden="true" />
                  ) : (
                    <InboxIcon className="size-4" aria-hidden="true" />
                  )
                }
                title={item.title}
                chips={
                  <>
                    {item.isTask && (
                      <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-on-primary-soft">
                        Task
                      </span>
                    )}
                    {item.event && (
                      <span className="rounded bg-plum-soft px-1.5 py-0.5 text-[11px] font-medium text-on-plum-soft">
                        Event
                      </span>
                    )}
                  </>
                }
                onClick={() => openEntity(item.id)}
                actions={
                  !isViewer && !selectMode ? (
                    <Menu.Root>
                      <Menu.Trigger asChild>
                        <IconButton aria-label={`Actions for ${item.title}`}>
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </IconButton>
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Content
                          align="end"
                          className="z-[70] min-w-[200px] rounded-xl border border-border-strong bg-surface-raised p-1 text-sm text-ink shadow-lg"
                        >
                          <Menu.Item
                            onSelect={() => void handleMove(item, 'resource')}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-plum-soft"
                          >
                            <FolderInput className="size-4 text-muted" aria-hidden="true" />
                            <span>Move to Resources</span>
                          </Menu.Item>
                          <Menu.Item
                            onSelect={() => void handleMove(item, 'project')}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-plum-soft"
                          >
                            <FolderInput className="size-4 text-muted" aria-hidden="true" />
                            <span>Move to Projects</span>
                          </Menu.Item>
                          <Menu.Item
                            onSelect={() => void handleMove(item, 'area')}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-plum-soft"
                          >
                            <FolderInput className="size-4 text-muted" aria-hidden="true" />
                            <span>Move to Areas</span>
                          </Menu.Item>
                          {linkTargets.length > 0 && (
                            <Menu.Sub>
                              <Menu.SubTrigger className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-plum-soft">
                                <Link2 className="size-4 text-muted" aria-hidden="true" />
                                <span>Link to Project/Area</span>
                              </Menu.SubTrigger>
                              <Menu.Portal>
                                <Menu.SubContent className="z-[70] min-w-[180px] rounded-xl border border-border-strong bg-surface-raised p-1 text-sm text-ink shadow-lg">
                                  {linkTargets.map((target) => (
                                    <Menu.Item
                                      key={target.id}
                                      onSelect={() => {
                                        createLink.mutate(
                                          { sourceId: item.id, targetId: target.id },
                                          {
                                            onSuccess: () => showToast(`Linked to ${target.title}`),
                                            onError: () => showUpdateFailed(),
                                          },
                                        );
                                      }}
                                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-plum-soft"
                                    >
                                      <span className="truncate">{target.title}</span>
                                      <span className="text-xs text-muted">{target.paraRole}</span>
                                    </Menu.Item>
                                  ))}
                                </Menu.SubContent>
                              </Menu.Portal>
                            </Menu.Sub>
                          )}
                          <Menu.Separator className="my-1 h-px bg-border" />
                          <Menu.Item
                            onSelect={() => void handleArchive(item)}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-plum-soft"
                          >
                            <Archive className="size-4 text-muted" aria-hidden="true" />
                            <span>Archive</span>
                          </Menu.Item>
                          <Menu.Item
                            onSelect={() => void handleDelete(item)}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-danger outline-none data-[highlighted]:bg-danger-bg"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                            <span>Delete</span>
                          </Menu.Item>
                        </Menu.Content>
                      </Menu.Portal>
                    </Menu.Root>
                  ) : undefined
                }
              />
            );
          })}
        </div>
      )}

      {!isViewer && selectMode && selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Batch actions"
          className="sticky bottom-4 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-strong bg-surface-raised px-4 py-3 shadow-lg"
        >
          <span className="text-sm font-medium text-heading">{selectedIds.size} selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={batchPending}
              onClick={() => void handleBatchMove('resource')}
            >
              Move to Resources
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={batchPending}
              onClick={() => void handleBatchMove('project')}
            >
              Move to Projects
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={batchPending}
              onClick={() => void handleBatchArchive()}
            >
              Archive
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={batchPending}
              onClick={() => void handleBatchDelete()}
            >
              Delete
            </Button>
          </div>
        </div>
      )}

      {selectedEntityId && (
        <EntityView
          entityId={selectedEntityId}
          spaceId={spaceId}
          mode="sheet"
          readOnly={isViewer}
          onClose={closeEntity}
          onExpand={() => void navigate(`/s/${spaceId}/e/${selectedEntityId}`)}
        />
      )}
    </Page>
  );
}
