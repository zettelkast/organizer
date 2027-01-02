import type { AgendaDeadline, AgendaEvent, AgendaTask, QueryParams } from '@organizer/shared';
import { Calendar as CalendarIcon, CheckCircle2, Circle, Clock, Flag, MapPin } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useAgenda, useCalendars, useUpdateCalendarSettings } from '../api/calendars.ts';
import { useEntities } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { useCompleteTaskInstance, useUndoTaskInstance } from '../api/tasks.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button } from '../components/ui/button.tsx';
import { CalendarDot } from '../components/ui/calendar-dot.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { FilterBar, type ActiveFilterChip } from '../components/ui/filter-bar.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { Select } from '../components/ui/select.tsx';
import { deviceTimeZone, formatDateShort } from '../lib/dates.ts';
import { formatTime, toLocal } from '../lib/time.ts';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { cn } from '../lib/utils.ts';

function formatEventTimeRange(ev: AgendaEvent, tz: string): string {
  if (ev.allDay) return 'All day';
  const start = formatTime(toLocal(ev.startsAt, tz));
  const end = formatTime(toLocal(ev.endsAt, tz));
  return `${start} – ${end}`;
}

export function AgendaPage() {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedEntityId = searchParams.get('entity');

  const tz = useMemo(() => deviceTimeZone(), []);
  const spacesQuery = useSpaces();
  const currentSpace = spacesQuery.data?.find((s) => s.id === spaceId);
  const isViewer = currentSpace?.role === 'viewer';

  const [showTasks, setShowTasks] = useState(true);
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>([]);
  const [selectedScopeId, setSelectedScopeId] = useState<string>('');

  const calendarsQuery = useCalendars(spaceId);
  const updateCalendarSettings = useUpdateCalendarSettings(spaceId);

  const projectsQuery = useEntities(spaceId, { paraRole: 'project' });
  const areasQuery = useEntities(spaceId, { paraRole: 'area' });

  const agendaQueryParams = useMemo<QueryParams>(() => {
    const q: QueryParams = { tz, showTomorrow: 'true' };
    if (!showTasks) q.types = 'events,deadlines';
    if (selectedAssignees.length > 0) q.assignees = selectedAssignees.join(',');
    if (selectedScopeId) q.links = selectedScopeId;
    return q;
  }, [tz, showTasks, selectedAssignees, selectedScopeId]);

  const agendaQuery = useAgenda(spaceId, agendaQueryParams);
  const completeTask = useCompleteTaskInstance();
  const undoTask = useUndoTaskInstance();

  const calendars = calendarsQuery.data?.calendars ?? [];
  const calendarMap = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);
  const visibleCalendarIds = useMemo(
    () => new Set(calendars.filter((c) => c.isVisible !== false).map((c) => c.id)),
    [calendars],
  );

  const scopeOptions = useMemo(() => {
    const projects = projectsQuery.data?.pages.flatMap((p) => p.items) ?? [];
    const areas = areasQuery.data?.pages.flatMap((p) => p.items) ?? [];
    return [
      ...projects.map((p) => ({ value: p.id, label: `${p.title} (Project)` })),
      ...areas.map((a) => ({ value: a.id, label: `${a.title} (Area)` })),
    ];
  }, [projectsQuery.data, areasQuery.data]);

  const knownPeople = useMemo(() => {
    const map = new Map<string, string>();
    const agenda = agendaQuery.data;
    if (agenda) {
      for (const item of [...agenda.overdue, ...agenda.today, ...agenda.tomorrow]) {
        if (item.kind === 'task') {
          for (const a of item.assignees) {
            map.set(a.id, a.name);
          }
        }
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [agendaQuery.data]);

  const assigneeOptions = useMemo(
    () => [
      { value: 'me', label: 'Assigned to me' },
      { value: 'unassigned', label: 'Unassigned' },
      ...knownPeople.map((p) => ({ value: p.id, label: p.name })),
    ],
    [knownPeople],
  );

  const openEntity = (entityId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('entity', entityId);
    setSearchParams(next);
  };

  const closeEntity = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('entity');
    setSearchParams(next);
  };

  const handleCompleteTask = (task: AgendaTask) => {
    if (isViewer) return;
    completeTask.mutate(
      { instanceId: task.instanceId, body: { baseVersion: task.version } },
      {
        onSuccess: (updated) => {
          showToast('Task completed', {
            action: {
              label: 'Undo',
              onClick: () => {
                undoTask.mutate({
                  instanceId: updated.id,
                  body: { baseVersion: updated.version },
                });
              },
            },
          });
        },
        onError: () => showUpdateFailed(),
      },
    );
  };

  const isEventVisible = (ev: AgendaEvent) => {
    if (calendars.length === 0) return true;
    return visibleCalendarIds.has(ev.calendarId);
  };

  const [nowMs] = useState(() => Date.now());
  const agenda = agendaQuery.data;

  const nowEvents = useMemo(() => {
    if (!agenda) return [];
    return agenda.today.filter((item): item is AgendaEvent => {
      if (item.kind !== 'event') return false;
      if (item.allDay || item.ended) return false;
      if (!isEventVisible(item)) return false;
      const start = Date.parse(item.startsAt);
      const end = Date.parse(item.endsAt);
      return Number.isFinite(start) && Number.isFinite(end) && start <= nowMs && nowMs <= end;
    });
  }, [agenda, nowMs, calendars.length, visibleCalendarIds]);

  const overdueItems = useMemo(() => {
    if (!agenda) return [];
    return agenda.overdue.filter((item) => (item.kind === 'task' ? showTasks : true));
  }, [agenda, showTasks]);

  const todayItems = useMemo(() => {
    if (!agenda) return [];
    const nowKeys = new Set(nowEvents.map((e) => `${e.entityId}:${e.key}`));
    return agenda.today.filter((item) => {
      if (item.kind === 'task') return showTasks;
      if (item.kind === 'event') {
        return isEventVisible(item) && !nowKeys.has(`${item.entityId}:${item.key}`);
      }
      return true;
    });
  }, [agenda, nowEvents, showTasks, calendars.length, visibleCalendarIds]);

  const tomorrowItems = useMemo(() => {
    if (!agenda) return [];
    return agenda.tomorrow.filter((item) => {
      if (item.kind === 'task') return showTasks;
      if (item.kind === 'event') return isEventVisible(item);
      return true;
    });
  }, [agenda, showTasks, calendars.length, visibleCalendarIds]);

  const activeFilters: ActiveFilterChip[] = useMemo(() => {
    const chips: ActiveFilterChip[] = [];
    for (const a of selectedAssignees) {
      const opt = assigneeOptions.find((o) => o.value === a);
      chips.push({
        id: `assignee-${a}`,
        label: 'Person',
        value: opt?.label ?? a,
        onRemove: () => setSelectedAssignees((prev) => prev.filter((x) => x !== a)),
      });
    }
    if (selectedScopeId) {
      const opt = scopeOptions.find((o) => o.value === selectedScopeId);
      chips.push({
        id: `scope-${selectedScopeId}`,
        label: 'Scope',
        value: opt?.label ?? selectedScopeId,
        onRemove: () => setSelectedScopeId(''),
      });
    }
    return chips;
  }, [selectedAssignees, selectedScopeId, assigneeOptions, scopeOptions]);

  const renderTaskRow = (task: AgendaTask) => {
    const isDone = task.status.category === 'done' || task.completedAt !== null;
    return (
      <EntityRow
        key={task.instanceId}
        title={task.title}
        selected={selectedEntityId === task.entityId}
        onClick={() => openEntity(task.entityId)}
        icon={
          /* eslint-disable-next-line no-restricted-syntax -- raw button: task completion toggle */
          <button
            type="button"
            aria-label={`Complete ${task.title}`}
            disabled={isViewer || isDone || completeTask.isPending}
            onClick={() => handleCompleteTask(task)}
            className={cn(
              'inline-flex size-5 items-center justify-center rounded-full text-muted transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
              !isViewer && !isDone && 'hover:text-primary',
              isViewer && 'cursor-not-allowed opacity-50',
            )}
          >
            {isDone ? (
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
            ) : (
              <Circle className="size-4" aria-hidden="true" />
            )}
          </button>
        }
        status={{ category: task.status.category, label: task.status.name }}
        meta={task.dueDate ? formatDateShort(task.dueDate) : undefined}
        chips={
          task.links.length > 0 ? (
            <>
              {task.links.map((link) => (
                <span
                  key={link.id}
                  className="rounded-full bg-plum-soft px-2 py-0.5 text-[11px] font-medium text-on-plum-soft"
                >
                  {link.title}
                </span>
              ))}
            </>
          ) : undefined
        }
      />
    );
  };

  const renderEventRow = (ev: AgendaEvent) => {
    const cal = calendarMap.get(ev.calendarId);
    const color = cal?.colorOverride ?? cal?.color;
    return (
      <EntityRow
        key={`${ev.entityId}:${ev.key}`}
        title={ev.title}
        selected={selectedEntityId === ev.entityId}
        onClick={() => openEntity(ev.entityId)}
        icon={<CalendarDot color={color} label={cal?.name ?? 'Calendar event'} />}
        meta={
          <span className="inline-flex items-center gap-2">
            {ev.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3" aria-hidden="true" />
                {ev.location}
              </span>
            )}
            <span>{formatEventTimeRange(ev, tz)}</span>
          </span>
        }
      />
    );
  };

  const renderDeadlineRow = (dl: AgendaDeadline) => (
    <EntityRow
      key={`deadline:${dl.entityId}`}
      title={dl.title}
      roleBadge="Deadline"
      selected={selectedEntityId === dl.entityId}
      onClick={() => openEntity(dl.entityId)}
      icon={<Flag className="size-4 text-attention-ink" aria-hidden="true" />}
      meta={formatDateShort(dl.deadline)}
    />
  );

  return (
    <Page width="wide">
      <PageHeader
        title="Agenda"
        subtitle={
          agenda ? `${formatDateShort(agenda.todayDate)} · ${tz}` : 'Your schedule and due tasks'
        }
        actions={
          <Button
            type="button"
            variant={showTasks ? 'primary' : 'secondary'}
            size="sm"
            aria-pressed={showTasks}
            onClick={() => setShowTasks((v) => !v)}
          >
            Tasks layer
          </Button>
        }
      />

      {/* Calendar visibility + People & PARA Scope filters */}
      <div className="mb-6 flex flex-col gap-3">
        {calendars.length > 0 && (
          <div role="group" aria-label="Calendars" className="flex flex-wrap items-center gap-1.5">
            {calendars.map((cal) => {
              const visible = cal.isVisible !== false;
              const color = cal.colorOverride ?? cal.color;
              return (
                /* eslint-disable-next-line no-restricted-syntax -- raw button: calendar visibility pill */
                <button
                  key={cal.id}
                  type="button"
                  aria-pressed={visible}
                  onClick={() =>
                    updateCalendarSettings.mutate({
                      id: cal.id,
                      body: { isVisible: !visible },
                    })
                  }
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                    visible
                      ? 'border-border-strong bg-surface-raised text-ink'
                      : 'border-border bg-surface text-muted opacity-60',
                  )}
                >
                  <CalendarDot color={color} />
                  <span>{cal.name}</span>
                </button>
              );
            })}
          </div>
        )}

        <FilterBar
          filters={activeFilters}
          onClearAll={() => {
            setSelectedAssignees([]);
            setSelectedScopeId('');
          }}
        >
          <Select
            compact
            aria-label="Filter by person"
            value=""
            placeholder="People"
            onValueChange={(val) => {
              if (!val) return;
              setSelectedAssignees((prev) => (prev.includes(val) ? prev : [...prev, val]));
            }}
            options={assigneeOptions}
          />
          <Select
            compact
            aria-label="Filter by PARA scope"
            value={selectedScopeId}
            placeholder="Project / Area"
            onValueChange={(val) => setSelectedScopeId(val)}
            options={scopeOptions}
          />
        </FilterBar>
      </div>

      {agendaQuery.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton variant="rect" className="h-20" />
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </div>
      ) : agendaQuery.isError ? (
        <EmptyState
          icon={<CalendarIcon className="size-5" aria-hidden="true" />}
          title="Couldn’t load agenda"
          description="Try again in a moment."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {/* NOW card */}
          {nowEvents.length > 0 && (
            <section
              aria-label="Happening now"
              data-testid="agenda-now-card"
              className="rounded-xl border border-primary/40 bg-primary-soft/40 p-4"
            >
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wider text-on-primary-soft uppercase">
                <Clock className="size-3.5" aria-hidden="true" />
                <span>NOW</span>
              </div>
              <div className="flex flex-col gap-1">{nowEvents.map((ev) => renderEventRow(ev))}</div>
            </section>
          )}

          {/* Overdue */}
          {overdueItems.length > 0 && (
            <section aria-labelledby="agenda-overdue-heading" className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h2
                  id="agenda-overdue-heading"
                  className="font-heading text-sm font-semibold text-danger"
                >
                  Overdue ({overdueItems.length})
                </h2>
              </div>
              <div className="rounded-xl border border-border-card bg-surface-raised p-1.5">
                {overdueItems.map((item) =>
                  item.kind === 'task' ? renderTaskRow(item) : renderDeadlineRow(item),
                )}
              </div>
            </section>
          )}

          {/* Today */}
          <section aria-labelledby="agenda-today-heading" className="flex flex-col gap-2">
            <h2
              id="agenda-today-heading"
              className="font-heading text-sm font-semibold text-heading"
            >
              Today{agenda ? ` · ${formatDateShort(agenda.todayDate)}` : ''}
            </h2>
            {todayItems.length === 0 && nowEvents.length === 0 ? (
              <EmptyState
                icon={<CalendarIcon className="size-5" aria-hidden="true" />}
                title="Nothing scheduled for today"
                description="Events and tasks due today will appear here."
              />
            ) : (
              <div className="rounded-xl border border-border-card bg-surface-raised p-1.5">
                {todayItems.map((item) => {
                  if (item.kind === 'task') return renderTaskRow(item);
                  if (item.kind === 'event') return renderEventRow(item);
                  return renderDeadlineRow(item);
                })}
              </div>
            )}
          </section>

          {/* Tomorrow */}
          <section aria-labelledby="agenda-tomorrow-heading" className="flex flex-col gap-2">
            <h2
              id="agenda-tomorrow-heading"
              className="font-heading text-sm font-semibold text-heading"
            >
              Tomorrow{agenda ? ` · ${formatDateShort(agenda.tomorrowDate)}` : ''}
            </h2>
            {tomorrowItems.length === 0 ? (
              <p className="rounded-xl border border-border-card bg-surface-raised px-4 py-3 text-sm text-muted">
                Nothing scheduled for tomorrow.
              </p>
            ) : (
              <div className="rounded-xl border border-border-card bg-surface-raised p-1.5">
                {tomorrowItems.map((item) => {
                  if (item.kind === 'task') return renderTaskRow(item);
                  if (item.kind === 'event') return renderEventRow(item);
                  return renderDeadlineRow(item);
                })}
              </div>
            )}
          </section>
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
