import type { ActivityEntry, QueryParams, RevisionOp, TaskExecutionLog } from '@organizer/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, History, Link2, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useActivity } from '../api/activity.ts';
import { useApi } from '../api/context.tsx';
import { useSpaces } from '../api/hooks.ts';
import {
  activityKey,
  entitiesKey,
  entityKey,
  taskExecutionLogsKey,
  taskInstancesKey,
} from '../api/keys.ts';
import { useSpaceTaskExecutionLogs, useTaskStatuses } from '../api/tasks.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { FilterBar, type ActiveFilterChip } from '../components/ui/filter-bar.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { SegmentedControl } from '../components/ui/segmented-control.tsx';
import { Select } from '../components/ui/select.tsx';
import { formatDateTime } from '../lib/dates.ts';
import { useDocumentTitle } from '../lib/document-title.ts';
import { showToast, showUpdateFailed } from '../lib/toast.ts';

type FeedKind = 'all' | 'revisions' | 'links' | 'tasks';

const FEED_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'revisions', label: 'Revisions' },
  { value: 'links', label: 'Links' },
  { value: 'tasks', label: 'Task logs' },
];

const OP_OPTIONS = [
  { value: 'all', label: 'All operations' },
  { value: 'create', label: 'Created' },
  { value: 'update', label: 'Updated' },
  { value: 'delete', label: 'Deleted' },
  { value: 'restore', label: 'Restored' },
];

const OP_LABELS: Record<RevisionOp, string> = {
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  restore: 'Restored',
};

type UnifiedItem =
  | { kind: 'revision' | 'link'; id: string; timestamp: string; entry: ActivityEntry }
  | { kind: 'task'; id: string; timestamp: string; log: TaskExecutionLog };

function isLinkEntry(entry: ActivityEntry): boolean {
  return entry.changedFields.includes('links');
}

function canUndoRevision(entry: ActivityEntry): boolean {
  return (
    entry.entityType === 'registry' &&
    entry.version > 1 &&
    entry.op !== 'create' &&
    entry.undidVersion === null
  );
}

export function ActivityPage() {
  useDocumentTitle('Activity');
  const { spaceId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const api = useApi();
  const qc = useQueryClient();
  const spaces = useSpaces();

  const kind = (searchParams.get('kind') as FeedKind | null) ?? 'all';
  const op = (searchParams.get('op') as RevisionOp | null) ?? null;
  const selectedEntityId = searchParams.get('entity');

  const role = spaces.data?.find((s) => s.id === spaceId)?.role;
  const readOnly = role === 'viewer';

  const activityQueryParams: QueryParams = useMemo(() => {
    const q: QueryParams = {};
    if (op) q.op = op;
    if (kind === 'links') q.entityType = 'link';
    return q;
  }, [op, kind]);

  const activity = useActivity(spaceId, activityQueryParams, {
    enabled: Boolean(spaceId) && kind !== 'tasks',
  });
  const taskLogs = useSpaceTaskExecutionLogs(
    spaceId,
    {},
    {
      enabled: Boolean(spaceId) && (kind === 'all' || kind === 'tasks'),
    },
  );
  const statuses = useTaskStatuses(spaceId);

  const statusNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of statuses.data?.statuses ?? []) map.set(s.id, s.name);
    return map;
  }, [statuses.data]);

  const undoRevision = useMutation({
    mutationFn: (entry: ActivityEntry) =>
      api.restoreEntityRevision(entry.entityId, entry.version - 1, {
        baseVersion: entry.version,
      }),
    onSuccess: (entity) => {
      void qc.invalidateQueries({ queryKey: activityKey(spaceId) });
      void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
      void qc.invalidateQueries({ queryKey: entityKey(entity.id) });
      showToast(`Undid change on “${entity.title}”`);
    },
    onError: () => showUpdateFailed(),
  });

  const undoTaskLog = useMutation({
    mutationFn: async (log: TaskExecutionLog) => {
      const entity = await api.getEntity(log.entityId);
      const instances = await api.listEntityTaskInstances(log.entityId);
      const inst = instances.items.find((i) => i.id === log.instanceId);
      if (!inst) throw new Error('Task instance not found');
      await api.undoTaskInstance(inst.id, {
        baseVersion: inst.version,
        statusId: log.fromStatusId ?? undefined,
      });
      return entity;
    },
    onSuccess: (entity) => {
      void qc.invalidateQueries({ queryKey: taskExecutionLogsKey(spaceId) });
      void qc.invalidateQueries({ queryKey: taskInstancesKey(spaceId) });
      void qc.invalidateQueries({ queryKey: activityKey(spaceId) });
      showToast(`Undid task status change on “${entity.title}”`);
    },
    onError: () => showUpdateFailed(),
  });

  const items: UnifiedItem[] = useMemo(() => {
    const list: UnifiedItem[] = [];
    if (kind !== 'tasks') {
      const entries = activity.data?.pages.flatMap((p) => p.items) ?? [];
      for (const entry of entries) {
        const entryKind = isLinkEntry(entry) ? 'link' : 'revision';
        if (kind === 'revisions' && entryKind !== 'revision') continue;
        if (kind === 'links' && entryKind !== 'link') continue;
        list.push({
          kind: entryKind,
          id: `rev-${entry.id}`,
          timestamp: entry.createdAt,
          entry,
        });
      }
    }
    if (kind === 'all' || kind === 'tasks') {
      const logs = taskLogs.data?.pages.flatMap((p) => p.items) ?? [];
      for (const log of logs) {
        list.push({
          kind: 'task',
          id: `task-${log.id}`,
          timestamp: log.changedAt,
          log,
        });
      }
    }
    list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return list;
  }, [activity.data, taskLogs.data, kind]);

  const updateParam = (key: string, value: string | null) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  };

  const activeChips: ActiveFilterChip[] = [];
  if (kind !== 'all') {
    activeChips.push({
      id: 'kind',
      label: 'Source',
      value: FEED_OPTIONS.find((o) => o.value === kind)?.label ?? kind,
      onRemove: () => updateParam('kind', null),
    });
  }
  if (op) {
    activeChips.push({
      id: 'op',
      label: 'Operation',
      value: OP_LABELS[op],
      onRemove: () => updateParam('op', null),
    });
  }

  const isLoading =
    (kind !== 'tasks' && activity.isPending) ||
    ((kind === 'all' || kind === 'tasks') && taskLogs.isPending);
  const isError =
    (kind !== 'tasks' && activity.isError) ||
    ((kind === 'all' || kind === 'tasks') && taskLogs.isError);
  const hasMore =
    (kind !== 'tasks' && Boolean(activity.hasNextPage)) ||
    ((kind === 'all' || kind === 'tasks') && Boolean(taskLogs.hasNextPage));

  const loadMore = () => {
    if (kind !== 'tasks' && activity.hasNextPage) void activity.fetchNextPage();
    if ((kind === 'all' || kind === 'tasks') && taskLogs.hasNextPage) void taskLogs.fetchNextPage();
  };

  return (
    <Page width="wide">
      <PageHeader
        title="Activity"
        subtitle="Recent revisions, link changes, and task execution history."
      />

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedControl
            aria-label="Activity source"
            value={kind}
            options={FEED_OPTIONS}
            onChange={(v) => updateParam('kind', v === 'all' ? null : v)}
          />
          {kind !== 'tasks' && (
            <div className="w-44">
              <Select
                aria-label="Filter by operation"
                value={op ?? 'all'}
                options={OP_OPTIONS}
                onValueChange={(v) => updateParam('op', v === 'all' ? null : v)}
              />
            </div>
          )}
        </div>

        {activeChips.length > 0 && (
          <FilterBar
            filters={activeChips}
            onClearAll={() => {
              updateParam('kind', null);
              updateParam('op', null);
            }}
          />
        )}

        {isLoading ? (
          <div aria-busy="true" className="flex flex-col gap-2">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : isError ? (
          <EmptyState
            title="Couldn’t load activity"
            description="Something went wrong while fetching the activity feed."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  void activity.refetch();
                  void taskLogs.refetch();
                }}
              >
                Retry
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<History className="size-5" aria-hidden="true" />}
            title="No activity yet"
            description="Changes to entities, links, and tasks will appear here."
          />
        ) : (
          <div className="flex flex-col gap-2">
            <ul
              aria-label="Activity feed"
              className="flex flex-col divide-y divide-border rounded-xl border border-border-card bg-surface-raised"
            >
              {items.map((item) => {
                if (item.kind === 'task') {
                  const { log } = item;
                  const fromName = log.fromStatusId
                    ? (statusNameById.get(log.fromStatusId) ?? 'Previous')
                    : null;
                  const toName = statusNameById.get(log.toStatusId) ?? 'Updated';
                  const summary = fromName
                    ? `Status: ${fromName} → ${toName}`
                    : `Status: ${toName}`;
                  return (
                    <li key={item.id} className="p-1">
                      <EntityRow
                        icon={<CheckSquare className="size-4" aria-hidden="true" />}
                        title={summary}
                        roleBadge="Task log"
                        selected={selectedEntityId === log.entityId}
                        onClick={() => updateParam('entity', log.entityId)}
                        meta={formatDateTime(log.changedAt)}
                        chips={
                          log.note ? (
                            <span className="text-xs text-muted">{log.note}</span>
                          ) : undefined
                        }
                        actions={
                          !readOnly && log.fromStatusId ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={undoTaskLog.isPending}
                              onClick={() => undoTaskLog.mutate(log)}
                            >
                              <RotateCcw className="size-3.5" aria-hidden="true" />
                              Undo
                            </Button>
                          ) : undefined
                        }
                      />
                    </li>
                  );
                }

                const { entry } = item;
                const label = OP_LABELS[entry.op] ?? entry.op;
                const title = entry.title ?? `Entity ${entry.entityId.slice(0, 8)}`;
                const icon =
                  item.kind === 'link' ? (
                    <Link2 className="size-4" aria-hidden="true" />
                  ) : (
                    <History className="size-4" aria-hidden="true" />
                  );

                return (
                  <li key={item.id} className="p-1">
                    <EntityRow
                      icon={icon}
                      title={title}
                      roleBadge={label}
                      selected={selectedEntityId === entry.entityId}
                      onClick={() => updateParam('entity', entry.entityId)}
                      meta={formatDateTime(entry.createdAt)}
                      chips={
                        entry.changedFields.length > 0 ? (
                          <span className="text-xs text-muted">
                            {entry.changedFields.join(', ')}
                          </span>
                        ) : undefined
                      }
                      actions={
                        !readOnly && canUndoRevision(entry) ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={undoRevision.isPending}
                            onClick={() => undoRevision.mutate(entry)}
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            Undo
                          </Button>
                        ) : undefined
                      }
                    />
                  </li>
                );
              })}
            </ul>

            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  disabled={activity.isFetchingNextPage || taskLogs.isFetchingNextPage}
                  onClick={loadMore}
                >
                  Load more
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedEntityId && (
        <EntityView
          entityId={selectedEntityId}
          spaceId={spaceId}
          mode="sheet"
          readOnly={readOnly}
          onClose={() => updateParam('entity', null)}
          onExpand={() => void navigate(`/s/${spaceId}/e/${selectedEntityId}`)}
        />
      )}
    </Page>
  );
}
