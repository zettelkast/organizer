import type { RegistryEntity, TaskStatus } from '@organizer/shared';
import { Clock, History } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useEntities } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import {
  useCreateTaskTimeLog,
  useDeleteTaskTimeLog,
  useEntityTaskTimeLogs,
  useSpaceTaskExecutionLogs,
  useTaskStatuses,
} from '../api/tasks.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { TextInput } from '../components/ui/field.tsx';
import { SegmentedControl } from '../components/ui/segmented-control.tsx';
import { Select } from '../components/ui/select.tsx';
import { StatusPill } from '../components/ui/status-pill.tsx';
import { TimeLogWidget, type TimeLogEntry } from '../components/ui/time-log-widget.tsx';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { PageHeader } from './PageHeader.tsx';

type LogTab = 'execution' | 'time';

function formatDuration(seconds: number): string {
  const mins = Math.round(seconds / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function TaskLogsPage() {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const spacesQuery = useSpaces();
  const isViewer = spacesQuery.data?.find((s) => s.id === spaceId)?.role === 'viewer';

  const [tab, setTab] = useState<LogTab>('execution');
  const [entityFilter, setEntityFilter] = useState<string>('all');
  const [userFilter, setUserFilter] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const selectedEntityId = searchParams.get('entity');

  const entitiesQuery = useEntities(spaceId, { isTask: 'true' });
  const statusesQuery = useTaskStatuses(spaceId);
  const execLogsQuery = useSpaceTaskExecutionLogs(
    spaceId,
    entityFilter !== 'all' ? { entityId: entityFilter } : {},
  );

  const taskEntities = useMemo(
    () => entitiesQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [entitiesQuery.data],
  );
  const entityById = useMemo(
    () => new Map<string, RegistryEntity>(taskEntities.map((e) => [e.id, e])),
    [taskEntities],
  );
  const statusById = useMemo(
    () => new Map<string, TaskStatus>((statusesQuery.data?.statuses ?? []).map((s) => [s.id, s])),
    [statusesQuery.data],
  );

  const activeTimeEntityId = entityFilter !== 'all' ? entityFilter : (taskEntities[0]?.id ?? '');

  const timeLogsQuery = useEntityTaskTimeLogs(
    activeTimeEntityId || undefined,
    {},
    {
      enabled: tab === 'time' && Boolean(activeTimeEntityId),
    },
  );
  const createTimeLog = useCreateTaskTimeLog(activeTimeEntityId);
  const deleteTimeLog = useDeleteTaskTimeLog(activeTimeEntityId);

  const filteredExecLogs = useMemo(() => {
    const raw = execLogsQuery.data?.pages.flatMap((p) => p.items) ?? [];
    return raw.filter((log) => {
      const datePart = log.changedAt.slice(0, 10);
      if (fromDate && datePart < fromDate) return false;
      if (toDate && datePart > toDate) return false;
      if (userFilter.trim() && !(log.changedBy ?? '').includes(userFilter.trim())) return false;
      return true;
    });
  }, [execLogsQuery.data, fromDate, toDate, userFilter]);

  const filteredTimeLogs = useMemo(() => {
    const raw = timeLogsQuery.data?.pages.flatMap((p) => p.items) ?? [];
    return raw.filter((log) => {
      const datePart = log.startedAt.slice(0, 10);
      if (fromDate && datePart < fromDate) return false;
      if (toDate && datePart > toDate) return false;
      if (userFilter.trim() && !log.userId.includes(userFilter.trim())) return false;
      return true;
    });
  }, [timeLogsQuery.data, fromDate, toDate, userFilter]);

  const totalTimeSeconds = useMemo(
    () => filteredTimeLogs.reduce((acc, log) => acc + log.durationSeconds, 0),
    [filteredTimeLogs],
  );

  const timeLogEntries = useMemo<TimeLogEntry[]>(
    () =>
      filteredTimeLogs.map((log) => ({
        id: log.id,
        durationMinutes: Math.max(1, Math.round(log.durationSeconds / 60)),
        note: log.note ?? undefined,
        loggedAt: log.startedAt,
      })),
    [filteredTimeLogs],
  );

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

  return (
    <Page width="wide">
      <PageHeader
        title="Task Logs"
        subtitle="Execution history and logged work intervals."
        actions={
          <SegmentedControl
            aria-label="Log view"
            value={tab}
            onChange={setTab}
            options={[
              {
                value: 'execution',
                label: 'Execution logs',
                icon: <History className="size-3.5" aria-hidden="true" />,
              },
              {
                value: 'time',
                label: 'Time logs',
                icon: <Clock className="size-3.5" aria-hidden="true" />,
              },
            ]}
          />
        }
      />

      <div
        role="region"
        aria-label="Log filters"
        className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-border-card bg-surface-raised p-3"
      >
        <Select
          compact
          aria-label="Filter by task"
          value={entityFilter}
          onValueChange={setEntityFilter}
          options={[
            { value: 'all', label: 'All tasks' },
            ...taskEntities.map((e) => ({ value: e.id, label: e.title })),
          ]}
        />
        <TextInput
          compact
          type="date"
          aria-label="From date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
        />
        <TextInput
          compact
          type="date"
          aria-label="To date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
        />
        <TextInput
          compact
          aria-label="Filter by user"
          placeholder="User ID…"
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          className="w-40"
        />
      </div>

      {tab === 'execution' ? (
        execLogsQuery.isPending ? (
          <div className="flex flex-col gap-2" aria-label="Loading execution logs">
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
        ) : filteredExecLogs.length === 0 ? (
          <EmptyState
            icon={<History className="size-5" aria-hidden="true" />}
            title="No execution logs"
            description="Status transitions and task completions will appear here."
          />
        ) : (
          <div className="flex flex-col divide-y divide-border/60 rounded-xl border border-border-card bg-surface-raised">
            {filteredExecLogs.map((log) => {
              const entity = entityById.get(log.entityId);
              const toStatus = statusById.get(log.toStatusId);
              const fromStatus = log.fromStatusId ? statusById.get(log.fromStatusId) : null;
              return (
                <EntityRow
                  key={log.id}
                  icon={<History className="size-4 text-muted" aria-hidden="true" />}
                  title={entity?.title ?? log.entityId.slice(0, 8)}
                  onClick={() => openEntity(log.entityId)}
                  chips={
                    <div className="flex items-center gap-1.5 text-xs">
                      {fromStatus && (
                        <>
                          <StatusPill
                            category={fromStatus.category}
                            label={fromStatus.name}
                            size="sm"
                          />
                          <span className="text-muted">→</span>
                        </>
                      )}
                      <StatusPill
                        category={toStatus?.category ?? 'open'}
                        label={toStatus?.name ?? log.toStatusId.slice(0, 8)}
                        size="sm"
                      />
                    </div>
                  }
                  meta={<span>{log.changedAt.slice(0, 16).replace('T', ' ')}</span>}
                />
              );
            })}
          </div>
        )
      ) : !activeTimeEntityId ? (
        <EmptyState
          icon={<Clock className="size-5" aria-hidden="true" />}
          title="No tasks to log time against"
          description="Create a task first to record work intervals."
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between rounded-xl border border-border-card bg-surface-raised px-4 py-3 text-sm">
            <span className="text-muted">
              Showing time logs for{' '}
              {/* eslint-disable-next-line no-restricted-syntax -- raw button: inline link target */}
              <button
                type="button"
                onClick={() => openEntity(activeTimeEntityId)}
                className="font-semibold text-heading hover:underline"
              >
                {entityById.get(activeTimeEntityId)?.title ?? activeTimeEntityId.slice(0, 8)}
              </button>
            </span>
            <span className="font-semibold text-heading">
              Total: {formatDuration(totalTimeSeconds)}
            </span>
          </div>

          <TimeLogWidget
            entries={timeLogEntries}
            disabled={isViewer}
            onAddManual={
              isViewer
                ? undefined
                : (durationMinutes, note) => {
                    const endedAt = new Date();
                    const startedAt = new Date(endedAt.getTime() - durationMinutes * 60_000);
                    createTimeLog.mutate(
                      {
                        startedAt: startedAt.toISOString(),
                        endedAt: endedAt.toISOString(),
                        note: note || null,
                      },
                      {
                        onSuccess: () => showToast(`Logged ${durationMinutes}m`),
                        onError: () => showUpdateFailed(),
                      },
                    );
                  }
            }
            onDeleteEntry={
              isViewer
                ? undefined
                : (logId) => {
                    deleteTimeLog.mutate(logId, {
                      onSuccess: () => showToast('Time log deleted'),
                      onError: () => showUpdateFailed(),
                    });
                  }
            }
          />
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
