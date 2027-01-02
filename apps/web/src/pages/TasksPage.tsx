import type {
  RegistryEntity,
  TaskInstance,
  TaskStatus,
  TaskStatusCategory,
} from '@organizer/shared';
import { Check, CheckSquare, Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCreateEntity, useEntities } from '../api/entities.ts';
import { useMe, useSpaces } from '../api/hooks.ts';
import {
  useCompleteTaskInstance,
  useSpaceTaskInstances,
  useTaskStatuses,
  useUndoTaskInstance,
  useUpdateTaskInstance,
} from '../api/tasks.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { AvatarStack } from '../components/ui/avatar-stack.tsx';
import { Button, IconButton } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { TextInput } from '../components/ui/field.tsx';
import { FilterBar, type ActiveFilterChip } from '../components/ui/filter-bar.tsx';
import { Select } from '../components/ui/select.tsx';
import { StatusSelect, type StatusOption } from '../components/ui/status-select.tsx';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { PageHeader } from './PageHeader.tsx';

type SortBy = 'dueDate' | 'title' | 'status';
type GroupBy = 'none' | 'status' | 'due';

const CATEGORY_ORDER: Record<TaskStatusCategory, number> = {
  open: 0,
  in_progress: 1,
  done: 2,
  skipped: 3,
};

export function TasksPage() {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const meQuery = useMe();
  const spacesQuery = useSpaces();
  const isViewer = spacesQuery.data?.find((s) => s.id === spaceId)?.role === 'viewer';

  const statusesQuery = useTaskStatuses(spaceId);
  const entitiesQuery = useEntities(spaceId, { isTask: 'true' });
  const instancesQuery = useSpaceTaskInstances(spaceId, { includeDone: 'true' });

  const createEntity = useCreateEntity(spaceId);
  const updateInstance = useUpdateTaskInstance();
  const completeInstance = useCompleteTaskInstance();
  const undoInstance = useUndoTaskInstance();

  const [categoryFilter, setCategoryFilter] = useState<string>('active');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [onlyToday, setOnlyToday] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>('dueDate');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');

  const [quickTitle, setQuickTitle] = useState('');
  const [quickDueDate, setQuickDueDate] = useState('');
  const [askTarget, setAskTarget] = useState<{
    instance: TaskInstance;
    entity: RegistryEntity | undefined;
    nextDate: string;
  } | null>(null);

  const selectedEntityId = searchParams.get('entity');
  const today = new Date().toISOString().slice(0, 10);

  const statuses = useMemo(() => statusesQuery.data?.statuses ?? [], [statusesQuery.data]);
  const statusById = useMemo(
    () => new Map<string, TaskStatus>(statuses.map((s) => [s.id, s])),
    [statuses],
  );
  const statusOptions = useMemo<StatusOption[]>(
    () => statuses.map((s) => ({ id: s.id, name: s.name, category: s.category })),
    [statuses],
  );

  const entityById = useMemo(() => {
    const items = entitiesQuery.data?.pages.flatMap((p) => p.items) ?? [];
    return new Map<string, RegistryEntity>(items.map((e) => [e.id, e]));
  }, [entitiesQuery.data]);

  const rawInstances = useMemo(
    () => instancesQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [instancesQuery.data],
  );

  const filteredInstances = useMemo(() => {
    const meId = meQuery.data?.id;
    const list = rawInstances.filter((inst) => {
      const status = inst.status ?? statusById.get(inst.statusId);
      const cat = status?.category ?? 'open';
      if (categoryFilter === 'active' && (cat === 'done' || cat === 'skipped')) return false;
      if (categoryFilter !== 'all' && categoryFilter !== 'active' && cat !== categoryFilter) {
        return false;
      }
      if (assigneeFilter === 'me' && meId && !inst.assignees.includes(meId)) return false;
      if (assigneeFilter === 'unassigned' && inst.assignees.length > 0) return false;
      if (onlyOverdue && (!inst.dueDate || inst.dueDate >= today)) return false;
      if (onlyToday && inst.dueDate !== today) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'title') {
        const ta = entityById.get(a.entityId)?.title ?? '';
        const tb = entityById.get(b.entityId)?.title ?? '';
        return ta.localeCompare(tb);
      }
      if (sortBy === 'status') {
        const ca = (a.status ?? statusById.get(a.statusId))?.category ?? 'open';
        const cb = (b.status ?? statusById.get(b.statusId))?.category ?? 'open';
        return CATEGORY_ORDER[ca] - CATEGORY_ORDER[cb];
      }
      const da = a.dueDate ?? '9999-12-31';
      const db = b.dueDate ?? '9999-12-31';
      return da.localeCompare(db);
    });
  }, [
    rawInstances,
    statusById,
    categoryFilter,
    assigneeFilter,
    meQuery.data?.id,
    onlyOverdue,
    onlyToday,
    today,
    sortBy,
    entityById,
  ]);

  const grouped = useMemo(() => {
    if (groupBy === 'none') {
      return [{ key: 'all', label: '', items: filteredInstances }];
    }
    const map = new Map<string, TaskInstance[]>();
    for (const inst of filteredInstances) {
      let label = 'Other';
      if (groupBy === 'status') {
        const st = inst.status ?? statusById.get(inst.statusId);
        label = st?.name ?? 'Open';
      } else if (groupBy === 'due') {
        if (!inst.dueDate) label = 'No due date';
        else if (inst.dueDate < today) label = 'Overdue';
        else if (inst.dueDate === today) label = 'Today';
        else label = 'Upcoming';
      }
      const arr = map.get(label) ?? [];
      arr.push(inst);
      map.set(label, arr);
    }
    return [...map.entries()].map(([label, items]) => ({ key: label, label, items }));
  }, [filteredInstances, groupBy, statusById, today]);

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

  const handleQuickAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    const title = quickTitle.trim();
    if (!title) return;
    try {
      await createEntity.mutateAsync({
        title,
        paraRole: 'inbox',
        isTask: true,
        dueDate: quickDueDate || null,
      });
      setQuickTitle('');
      setQuickDueDate('');
    } catch {
      showUpdateFailed();
    }
  };

  const doComplete = (inst: TaskInstance, entity: RegistryEntity | undefined, note?: string) => {
    completeInstance.mutate(
      { instanceId: inst.id, body: { baseVersion: inst.version, ...(note ? { note } : {}) } },
      {
        onSuccess: (completed) => {
          showToast(`Completed ${entity?.title ?? 'task'}`, {
            action: {
              label: 'Undo',
              onClick: () => {
                undoInstance.mutate(
                  { instanceId: completed.id, body: { baseVersion: completed.version } },
                  { onError: () => showUpdateFailed() },
                );
              },
            },
          });
        },
        onError: () => showUpdateFailed(),
      },
    );
  };

  const handleCompleteClick = (inst: TaskInstance) => {
    if (isViewer) return;
    const entity = entityById.get(inst.entityId);
    if (entity?.task?.repeatMode === 'ask') {
      setAskTarget({ instance: inst, entity, nextDate: today });
      return;
    }
    doComplete(inst, entity);
  };

  const activeFilters: ActiveFilterChip[] = [];
  if (categoryFilter !== 'active') {
    activeFilters.push({
      id: 'status',
      label: 'Status',
      value: categoryFilter,
      onRemove: () => setCategoryFilter('active'),
    });
  }
  if (assigneeFilter !== 'all') {
    activeFilters.push({
      id: 'assignee',
      label: 'Assignee',
      value: assigneeFilter,
      onRemove: () => setAssigneeFilter('all'),
    });
  }
  if (onlyOverdue) {
    activeFilters.push({
      id: 'overdue',
      label: 'Overdue',
      onRemove: () => setOnlyOverdue(false),
    });
  }
  if (onlyToday) {
    activeFilters.push({
      id: 'today',
      label: 'Today',
      onRemove: () => setOnlyToday(false),
    });
  }

  return (
    <Page width="wide">
      <PageHeader title="Tasks" subtitle="Active task instances across this space." />

      <div className="mb-4 flex flex-col gap-3">
        <FilterBar
          filters={activeFilters}
          onClearAll={() => {
            setCategoryFilter('active');
            setAssigneeFilter('all');
            setOnlyOverdue(false);
            setOnlyToday(false);
          }}
        >
          <Select
            compact
            aria-label="Filter by status"
            value={categoryFilter}
            onValueChange={setCategoryFilter}
            options={[
              { value: 'active', label: 'Active (Open & In progress)' },
              { value: 'open', label: 'Open' },
              { value: 'in_progress', label: 'In progress' },
              { value: 'done', label: 'Done' },
              { value: 'skipped', label: 'Skipped' },
              { value: 'all', label: 'All statuses' },
            ]}
          />
          <Select
            compact
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onValueChange={setAssigneeFilter}
            options={[
              { value: 'all', label: 'All assignees' },
              { value: 'me', label: 'Assigned to me' },
              { value: 'unassigned', label: 'Unassigned' },
            ]}
          />
          <Button
            type="button"
            variant={onlyOverdue ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={onlyOverdue}
            onClick={() => setOnlyOverdue((v) => !v)}
          >
            Overdue
          </Button>
          <Button
            type="button"
            variant={onlyToday ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={onlyToday}
            onClick={() => setOnlyToday((v) => !v)}
          >
            Today
          </Button>
          <Select
            compact
            aria-label="Sort tasks"
            value={sortBy}
            onValueChange={(v) => setSortBy(v as SortBy)}
            options={[
              { value: 'dueDate', label: 'Sort: Due date' },
              { value: 'title', label: 'Sort: Title' },
              { value: 'status', label: 'Sort: Status' },
            ]}
          />
          <Select
            compact
            aria-label="Group tasks"
            value={groupBy}
            onValueChange={(v) => setGroupBy(v as GroupBy)}
            options={[
              { value: 'none', label: 'No grouping' },
              { value: 'status', label: 'Group: Status' },
              { value: 'due', label: 'Group: Due' },
            ]}
          />
        </FilterBar>

        {!isViewer && (
          <form
            onSubmit={(e) => void handleQuickAdd(e)}
            aria-label="Quick add task"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-border-card bg-surface-raised p-3"
          >
            <TextInput
              aria-label="New task title"
              placeholder="Add a task…"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              className="min-w-48 flex-1"
            />
            <TextInput
              type="date"
              aria-label="New task due date"
              value={quickDueDate}
              onChange={(e) => setQuickDueDate(e.target.value)}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={createEntity.isPending || !quickTitle.trim()}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>Add task</span>
            </Button>
          </form>
        )}
      </div>

      {askTarget && (
        <div
          role="dialog"
          aria-label="Schedule next occurrence"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border-strong bg-surface-raised p-3"
        >
          <span className="text-sm font-medium text-heading">
            Next due date for {askTarget.entity?.title ?? 'routine'}:
          </span>
          <TextInput
            compact
            type="date"
            aria-label="Next occurrence date"
            value={askTarget.nextDate}
            onChange={(e) => setAskTarget({ ...askTarget, nextDate: e.target.value })}
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              const target = askTarget;
              setAskTarget(null);
              doComplete(target.instance, target.entity, `Next: ${target.nextDate}`);
            }}
          >
            Complete
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setAskTarget(null)}>
            Cancel
          </Button>
        </div>
      )}

      {instancesQuery.isPending ? (
        <div className="flex flex-col gap-2" aria-label="Loading tasks">
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : filteredInstances.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="size-5" aria-hidden="true" />}
          title="No tasks match"
          description="Try clearing a filter or add a new task above."
        />
      ) : (
        <div className="flex flex-col gap-5">
          {grouped.map((section) => (
            <section key={section.key} className="flex flex-col gap-2">
              {section.label && (
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {section.label} ({section.items.length})
                </h2>
              )}
              <div className="flex flex-col divide-y divide-border/60 rounded-xl border border-border-card bg-surface-raised">
                {section.items.map((inst) => {
                  const entity = entityById.get(inst.entityId);
                  const title = entity?.title ?? 'Untitled task';
                  const status = inst.status ?? statusById.get(inst.statusId);
                  const isDone = status?.category === 'done' || status?.category === 'skipped';
                  return (
                    <EntityRow
                      key={inst.id}
                      icon={
                        <IconButton
                          aria-label={`Complete ${title}`}
                          disabled={isViewer || isDone}
                          onClick={() => handleCompleteClick(inst)}
                        >
                          <Check className="size-4" aria-hidden="true" />
                        </IconButton>
                      }
                      title={title}
                      onClick={() => openEntity(inst.entityId)}
                      meta={
                        <div className="flex items-center gap-2">
                          {inst.assignees.length > 0 && (
                            <AvatarStack
                              people={inst.assignees.map((id) => ({ id, name: id.slice(0, 6) }))}
                              size="sm"
                            />
                          )}
                          <TextInput
                            compact
                            type="date"
                            aria-label={`Due date for ${title}`}
                            disabled={isViewer}
                            value={inst.dueDate ?? ''}
                            onChange={(e) => {
                              updateInstance.mutate(
                                {
                                  instanceId: inst.id,
                                  body: {
                                    baseVersion: inst.version,
                                    dueDate: e.target.value || null,
                                  },
                                },
                                { onError: () => showUpdateFailed() },
                              );
                            }}
                          />
                        </div>
                      }
                      actions={
                        statusOptions.length > 0 ? (
                          <StatusSelect
                            options={statusOptions}
                            value={inst.statusId}
                            disabled={isViewer}
                            onChange={(statusId) => {
                              updateInstance.mutate(
                                {
                                  instanceId: inst.id,
                                  body: { baseVersion: inst.version, statusId },
                                },
                                { onError: () => showUpdateFailed() },
                              );
                            }}
                          />
                        ) : undefined
                      }
                    />
                  );
                })}
              </div>
            </section>
          ))}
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
