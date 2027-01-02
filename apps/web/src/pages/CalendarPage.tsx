import type { CalendarTaskItem, Occurrence, OccurrenceScope, QueryParams } from '@organizer/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Calendar as CalendarIcon,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Plus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCalendarRange, useCalendars, useUpdateCalendarSettings } from '../api/calendars.ts';
import { useApi } from '../api/context.tsx';
import { useCreateEntity } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { agendaKey, calendarRangeKey, entitiesKey, entityKey } from '../api/keys.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button, IconButton } from '../components/ui/button.tsx';
import { CalendarDot } from '../components/ui/calendar-dot.tsx';
import {
  CalendarGrid,
  EventBlock,
  MonthGrid,
  type CalendarGridDay,
  type MonthGridCell,
} from '../components/ui/calendar-grid.tsx';
import { DatePicker, useWeekStart } from '../components/ui/date-picker.tsx';
import { Modal } from '../components/ui/dialog.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { SegmentedControl } from '../components/ui/segmented-control.tsx';
import { deviceTimeZone, formatDateShort, todayLocal } from '../lib/dates.ts';
import {
  addDays,
  addMinutes,
  addMonths,
  formatTime,
  minutesBetween,
  startOfMonth,
  startOfWeek,
  toLocal,
} from '../lib/time.ts';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { cn } from '../lib/utils.ts';

export type CalendarViewMode = 'day' | 'week' | 'month';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseView(raw: string | null): CalendarViewMode {
  if (raw === 'day' || raw === 'week' || raw === 'month') return raw;
  return 'week';
}

function parseDate(raw: string | null, fallback: string): string {
  return raw && ISO_DATE_RE.test(raw) ? raw : fallback;
}

function formatDayHeader(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y ?? 2027, (m ?? 1) - 1, d ?? 1);
  const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(dt);
  return `${weekday} ${formatDateShort(iso)}`;
}

function eventDateKey(ev: Occurrence, tz: string): string {
  if (ev.allDay && ev.startDate) return ev.startDate;
  return toLocal(ev.startsAt, tz).slice(0, 10);
}

interface PendingOccurrenceEdit {
  occurrence: Occurrence;
  actionLabel: string;
  nextStartLocal?: string;
  nextEndLocal?: string;
  nextStartDate?: string;
  nextEndDate?: string;
  prevStartLocal?: string;
  prevEndLocal?: string;
  prevStartDate?: string;
  prevEndDate?: string;
}

export function CalendarPage() {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const api = useApi();
  const qc = useQueryClient();

  const today = useMemo(() => todayLocal(), []);
  const tz = useMemo(() => deviceTimeZone(), []);
  const weekStart = useWeekStart();

  const view = parseView(searchParams.get('view'));
  const activeDate = parseDate(searchParams.get('date'), today);
  const selectedEntityId = searchParams.get('entity');

  const spacesQuery = useSpaces();
  const currentSpace = spacesQuery.data?.find((s) => s.id === spaceId);
  const isViewer = currentSpace?.role === 'viewer';

  const [showTasks, setShowTasks] = useState(true);
  const [draggingOcc, setDraggingOcc] = useState<Occurrence | null>(null);
  const [pendingRecurringEdit, setPendingRecurringEdit] = useState<PendingOccurrenceEdit | null>(
    null,
  );

  const calendarsQuery = useCalendars(spaceId);
  const updateCalendarSettings = useUpdateCalendarSettings(spaceId);
  const createEntity = useCreateEntity(spaceId);

  const calendars = calendarsQuery.data?.calendars ?? [];
  const calendarMap = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);
  const visibleCalendars = useMemo(
    () => calendars.filter((c) => c.isVisible !== false),
    [calendars],
  );
  const visibleCalendarIds = useMemo(
    () => new Set(visibleCalendars.map((c) => c.id)),
    [visibleCalendars],
  );

  // Date range for API query
  const { rangeFrom, rangeTo, gridDays, monthCells } = useMemo(() => {
    if (view === 'day') {
      const days: CalendarGridDay[] = [
        { key: activeDate, label: formatDayHeader(activeDate), isToday: activeDate === today },
      ];
      return {
        rangeFrom: activeDate,
        rangeTo: addDays(activeDate, 1),
        gridDays: days,
        monthCells: [] as MonthGridCell[],
      };
    }
    if (view === 'week') {
      const start = startOfWeek(activeDate, weekStart);
      const days: CalendarGridDay[] = Array.from({ length: 7 }, (_, i) => {
        const key = addDays(start, i);
        return { key, label: formatDayHeader(key), isToday: key === today };
      });
      return {
        rangeFrom: start,
        rangeTo: addDays(start, 7),
        gridDays: days,
        monthCells: [] as MonthGridCell[],
      };
    }
    const firstOfMonth = startOfMonth(activeDate);
    const gridStart = startOfWeek(firstOfMonth, weekStart);
    const monthPrefix = activeDate.slice(0, 7);
    const cells: MonthGridCell[] = Array.from({ length: 42 }, (_, i) => {
      const key = addDays(gridStart, i);
      return {
        key,
        dayNumber: Number(key.slice(8, 10)),
        isCurrentMonth: key.slice(0, 7) === monthPrefix,
        isToday: key === today,
      };
    });
    return {
      rangeFrom: gridStart,
      rangeTo: addDays(gridStart, 42),
      gridDays: [] as CalendarGridDay[],
      monthCells: cells,
    };
  }, [view, activeDate, weekStart, today]);

  const calendarQueryParams = useMemo<QueryParams>(() => {
    const q: QueryParams = {
      from: rangeFrom,
      to: rangeTo,
      tz,
      types: showTasks ? 'events,tasks,projects' : 'events,projects',
    };
    if (calendars.length > 0 && visibleCalendars.length < calendars.length) {
      if (visibleCalendars.length > 0) {
        q.calendarIds = visibleCalendars.map((c) => c.id).join(',');
      }
    }
    return q;
  }, [rangeFrom, rangeTo, tz, showTasks, calendars.length, visibleCalendars]);

  const rangeQuery = useCalendarRange(spaceId, calendarQueryParams);

  // Generic mutation for patching non-recurring event or recurring occurrence
  const applyEventEdit = useMutation({
    mutationFn: async ({
      edit,
      scope,
    }: {
      edit: PendingOccurrenceEdit;
      scope?: OccurrenceScope;
    }) => {
      const entity = await api.getEntity(edit.occurrence.entityId);
      if (edit.occurrence.recurring && scope) {
        return api.patchOccurrence(edit.occurrence.entityId, edit.occurrence.key, {
          baseVersion: entity.version,
          scope,
          ...(edit.occurrence.allDay
            ? { startDate: edit.nextStartDate, endDate: edit.nextEndDate }
            : {
                startLocal: edit.nextStartLocal,
                endLocal: edit.nextEndLocal,
                timezone: edit.occurrence.timezone,
              }),
        });
      }
      return api.patchEntity(edit.occurrence.entityId, {
        baseVersion: entity.version,
        event: edit.occurrence.allDay
          ? { startDate: edit.nextStartDate, endDate: edit.nextEndDate }
          : { startLocal: edit.nextStartLocal, endLocal: edit.nextEndLocal },
      });
    },
    onSuccess: (updated, { edit, scope }) => {
      qc.setQueryData(entityKey(updated.id), updated);
      void qc.invalidateQueries({ queryKey: calendarRangeKey(spaceId) });
      void qc.invalidateQueries({ queryKey: agendaKey(spaceId) });
      void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
      showToast(edit.actionLabel, {
        action: {
          label: 'Undo',
          onClick: () => {
            if (edit.occurrence.recurring && scope) {
              void api
                .patchOccurrence(edit.occurrence.entityId, edit.occurrence.key, {
                  baseVersion: updated.version,
                  scope,
                  ...(edit.occurrence.allDay
                    ? { startDate: edit.prevStartDate, endDate: edit.prevEndDate }
                    : {
                        startLocal: edit.prevStartLocal,
                        endLocal: edit.prevEndLocal,
                        timezone: edit.occurrence.timezone,
                      }),
                })
                .then(() => {
                  void qc.invalidateQueries({ queryKey: calendarRangeKey(spaceId) });
                });
            } else {
              void api
                .patchEntity(edit.occurrence.entityId, {
                  baseVersion: updated.version,
                  event: edit.occurrence.allDay
                    ? { startDate: edit.prevStartDate, endDate: edit.prevEndDate }
                    : { startLocal: edit.prevStartLocal, endLocal: edit.prevEndLocal },
                })
                .then(() => {
                  void qc.invalidateQueries({ queryKey: calendarRangeKey(spaceId) });
                });
            }
          },
        },
      });
    },
    onError: () => showUpdateFailed(),
  });

  const updateParams = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next);
  };

  const openEntity = (entityId: string) => updateParams({ entity: entityId });
  const closeEntity = () => updateParams({ entity: null });

  const stepDate = (dir: -1 | 1) => {
    const next =
      view === 'day'
        ? addDays(activeDate, dir)
        : view === 'week'
          ? addDays(activeDate, dir * 7)
          : addMonths(activeDate, dir);
    updateParams({ date: next });
  };

  const visibleEvents = useMemo(() => {
    const events = rangeQuery.data?.events ?? [];
    if (calendars.length === 0) return events;
    return events.filter((ev) => visibleCalendarIds.has(ev.calendarId));
  }, [rangeQuery.data?.events, calendars.length, visibleCalendarIds]);

  const activeTasks = useMemo(() => {
    if (!showTasks) return [];
    return (rangeQuery.data?.tasks ?? []).filter((t) => Boolean(t.dueDate));
  }, [rangeQuery.data?.tasks, showTasks]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    for (const ev of visibleEvents) {
      const key = eventDateKey(ev, tz);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [visibleEvents, tz]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, CalendarTaskItem[]>();
    for (const t of activeTasks) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate) ?? [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [activeTasks]);

  const triggerEdit = (edit: PendingOccurrenceEdit) => {
    if (isViewer) return;
    if (edit.occurrence.recurring) {
      setPendingRecurringEdit(edit);
    } else {
      applyEventEdit.mutate({ edit });
    }
  };

  const handleDropOnDay = (targetDay: string) => {
    if (isViewer || !draggingOcc) return;
    const occ = draggingOcc;
    setDraggingOcc(null);
    const currentDay = eventDateKey(occ, tz);
    if (currentDay === targetDay) return;

    if (occ.allDay) {
      triggerEdit({
        occurrence: occ,
        actionLabel: 'Event moved',
        nextStartDate: targetDay,
        nextEndDate: targetDay,
        prevStartDate: occ.startDate ?? currentDay,
        prevEndDate: occ.endDate ?? currentDay,
      });
    } else {
      const prevStart = toLocal(occ.startsAt, tz);
      const prevEnd = toLocal(occ.endsAt, tz);
      const duration = Math.max(15, minutesBetween(prevStart, prevEnd));
      const nextStart = `${targetDay}T${prevStart.slice(11, 16)}:00`;
      const nextEnd = `${addMinutes(nextStart.slice(0, 16), duration)}:00`;
      triggerEdit({
        occurrence: occ,
        actionLabel: 'Event moved',
        nextStartLocal: nextStart,
        nextEndLocal: nextEnd,
        prevStartLocal: `${prevStart}:00`,
        prevEndLocal: `${prevEnd}:00`,
      });
    }
  };

  const handleResizeEvent = (occ: Occurrence, deltaMinutes = 30) => {
    if (isViewer || occ.allDay) return;
    const prevStart = toLocal(occ.startsAt, tz);
    const prevEnd = toLocal(occ.endsAt, tz);
    const nextEnd = addMinutes(prevEnd, deltaMinutes);
    triggerEdit({
      occurrence: occ,
      actionLabel: 'Event resized',
      nextStartLocal: `${prevStart}:00`,
      nextEndLocal: `${nextEnd}:00`,
      prevStartLocal: `${prevStart}:00`,
      prevEndLocal: `${prevEnd}:00`,
    });
  };

  const handleCreateAtDay = (dayKey: string, hour = 9) => {
    if (isViewer) return;
    const defaultCal = calendars.find((c) => c.isDefault) ?? calendars[0];
    if (!defaultCal) return;
    const hh = String(hour).padStart(2, '0');
    const nextHh = String(Math.min(23, hour + 1)).padStart(2, '0');
    createEntity.mutate(
      {
        title: 'New event',
        paraRole: 'inbox',
        event: {
          calendarId: defaultCal.id,
          allDay: false,
          startLocal: `${dayKey}T${hh}:00:00`,
          endLocal: `${dayKey}T${nextHh}:00:00`,
          timezone: tz,
        },
      },
      {
        onSuccess: (created) => {
          showToast('Event created', {
            action: {
              label: 'Undo',
              onClick: () => {
                void api
                  .deleteEntity(created.id, { baseVersion: created.version })
                  .then(() => qc.invalidateQueries({ queryKey: calendarRangeKey(spaceId) }));
              },
            },
          });
          openEntity(created.id);
        },
        onError: () => showUpdateFailed(),
      },
    );
  };

  const colorForEvent = (ev: Occurrence) => {
    const cal = calendarMap.get(ev.calendarId);
    return cal?.colorOverride ?? cal?.color;
  };

  const populatedMonthCells: MonthGridCell[] = useMemo(() => {
    if (view !== 'month') return [];
    return monthCells.map((cell) => {
      const dayEvents = eventsByDay.get(cell.key) ?? [];
      const dayTasks = tasksByDay.get(cell.key) ?? [];
      return {
        ...cell,
        events: (
          <div
            data-testid={`month-cell-${cell.key}`}
            onDragOver={isViewer ? undefined : (e) => e.preventDefault()}
            onDrop={isViewer ? undefined : () => handleDropOnDay(cell.key)}
            className="flex flex-col gap-1"
          >
            {dayEvents.map((ev) => (
              <div
                key={`${ev.entityId}:${ev.key}`}
                draggable={!isViewer}
                onDragStart={() => setDraggingOcc(ev)}
                onDragEnd={() => setDraggingOcc(null)}
              >
                <EventBlock
                  compact
                  title={ev.title}
                  timeLabel={ev.allDay ? undefined : formatTime(toLocal(ev.startsAt, tz))}
                  color={colorForEvent(ev)}
                  onClick={() => openEntity(ev.entityId)}
                />
              </div>
            ))}
            {dayTasks.map((task) => (
              /* eslint-disable-next-line no-restricted-syntax -- raw button: compact calendar task chip */
              <button
                key={task.id}
                type="button"
                onClick={() => openEntity(task.entityId)}
                className="flex w-full items-center gap-1 truncate rounded-md border border-border bg-surface px-1.5 py-0.5 text-left text-[11px] font-medium text-ink hover:bg-plum-soft"
              >
                <CheckSquare className="size-3 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">{task.title}</span>
              </button>
            ))}
          </div>
        ),
      };
    });
  }, [view, monthCells, eventsByDay, tasksByDay, isViewer, tz, calendarMap]);

  return (
    <Page width="full">
      <PageHeader
        title="Calendar"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => updateParams({ date: today })}
              >
                Today
              </Button>
              <IconButton aria-label="Previous period" onClick={() => stepDate(-1)}>
                <ChevronLeft className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton aria-label="Next period" onClick={() => stepDate(1)}>
                <ChevronRight className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
            <DatePicker
              compact
              clearable={false}
              aria-label="Jump to date"
              value={activeDate}
              onValueChange={(nextDate) => {
                if (nextDate) updateParams({ date: nextDate });
              }}
              className="w-36"
            />
            <SegmentedControl<CalendarViewMode>
              aria-label="Calendar view"
              value={view}
              onChange={(nextView) => updateParams({ view: nextView })}
              options={[
                { value: 'day', label: 'Day' },
                { value: 'week', label: 'Week' },
                { value: 'month', label: 'Month' },
              ]}
            />
            <Button
              type="button"
              variant={showTasks ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={showTasks}
              onClick={() => setShowTasks((v) => !v)}
            >
              Tasks layer
            </Button>
            {!isViewer && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => handleCreateAtDay(activeDate, 9)}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>New event</span>
              </Button>
            )}
          </div>
        }
      />

      {/* Calendar visibility strip */}
      {calendars.length > 0 && (
        <div
          role="group"
          aria-label="Calendars"
          className="mb-4 flex flex-wrap items-center gap-1.5"
        >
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

      {rangeQuery.isPending ? (
        <Skeleton variant="rect" className="h-96" />
      ) : rangeQuery.isError ? (
        <EmptyState
          icon={<CalendarIcon className="size-5" aria-hidden="true" />}
          title="Couldn’t load calendar"
          description="Try again in a moment."
        />
      ) : view === 'month' ? (
        <MonthGrid
          cells={populatedMonthCells}
          onSelectDay={(dayKey) => updateParams({ view: 'day', date: dayKey })}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {/* All-day & Tasks band */}
          <div
            data-testid="all-day-band"
            className="overflow-hidden rounded-xl border border-border-card bg-surface-raised"
          >
            <div
              className="grid"
              style={{ gridTemplateColumns: `56px repeat(${gridDays.length}, minmax(0, 1fr))` }}
            >
              <div className="flex items-center justify-end border-r border-border px-2 py-2 text-[11px] font-medium text-muted">
                All day
              </div>
              {gridDays.map((day) => {
                const allDayEvents = (eventsByDay.get(day.key) ?? []).filter((e) => e.allDay);
                const dayTasks = tasksByDay.get(day.key) ?? [];
                return (
                  <div
                    key={day.key}
                    data-testid={`all-day-cell-${day.key}`}
                    onDragOver={isViewer ? undefined : (e) => e.preventDefault()}
                    onDrop={isViewer ? undefined : () => handleDropOnDay(day.key)}
                    className="flex min-h-10 flex-col gap-1 border-r border-border p-1.5 last:border-r-0"
                  >
                    {allDayEvents.map((ev) => (
                      <div
                        key={`${ev.entityId}:${ev.key}`}
                        draggable={!isViewer}
                        onDragStart={() => setDraggingOcc(ev)}
                        onDragEnd={() => setDraggingOcc(null)}
                      >
                        <EventBlock
                          compact
                          title={ev.title}
                          color={colorForEvent(ev)}
                          onClick={() => openEntity(ev.entityId)}
                        />
                      </div>
                    ))}
                    {dayTasks.map((task) => (
                      /* eslint-disable-next-line no-restricted-syntax -- raw button: all-day task chip */
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => openEntity(task.entityId)}
                        className="flex w-full items-center gap-1 truncate rounded-md border border-border bg-surface px-1.5 py-0.5 text-left text-xs font-medium text-ink hover:bg-plum-soft"
                      >
                        <CheckSquare className="size-3 shrink-0 text-primary" aria-hidden="true" />
                        <span className="truncate">{task.title}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Timed events grid */}
          <CalendarGrid
            days={gridDays}
            renderDayContent={(dayKey) => {
              const timedEvents = (eventsByDay.get(dayKey) ?? []).filter((e) => !e.allDay);
              return (
                <div
                  data-testid={`day-column-${dayKey}`}
                  onDragOver={isViewer ? undefined : (e) => e.preventDefault()}
                  onDrop={isViewer ? undefined : () => handleDropOnDay(dayKey)}
                  onDoubleClick={isViewer ? undefined : () => handleCreateAtDay(dayKey, 10)}
                  className="flex h-full flex-col gap-1"
                >
                  {timedEvents.map((ev) => (
                    <div
                      key={`${ev.entityId}:${ev.key}`}
                      draggable={!isViewer}
                      onDragStart={() => setDraggingOcc(ev)}
                      onDragEnd={() => setDraggingOcc(null)}
                      className="group relative"
                    >
                      <EventBlock
                        title={ev.title}
                        timeLabel={`${formatTime(toLocal(ev.startsAt, tz))} – ${formatTime(toLocal(ev.endsAt, tz))}`}
                        color={colorForEvent(ev)}
                        onClick={() => openEntity(ev.entityId)}
                      />
                      {!isViewer && (
                        /* eslint-disable-next-line no-restricted-syntax -- raw button: event resize handle */
                        <button
                          type="button"
                          aria-label={`Extend ${ev.title} by 30 minutes`}
                          data-testid={`resize-handle-${ev.key}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleResizeEvent(ev, 30);
                          }}
                          className="mt-0.5 h-1.5 w-full cursor-ns-resize rounded-b bg-border-strong/50 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-focus-ring"
                        />
                      )}
                    </div>
                  ))}
                </div>
              );
            }}
          />
        </div>
      )}

      {/* Recurring event scope modal */}
      <Modal
        open={pendingRecurringEdit !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRecurringEdit(null);
        }}
        title="Edit recurring event"
        description="Choose which occurrences of this recurring event should be updated."
      >
        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              if (!pendingRecurringEdit) return;
              const edit = pendingRecurringEdit;
              setPendingRecurringEdit(null);
              applyEventEdit.mutate({ edit, scope: 'only_this' });
            }}
          >
            This event
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              if (!pendingRecurringEdit) return;
              const edit = pendingRecurringEdit;
              setPendingRecurringEdit(null);
              applyEventEdit.mutate({ edit, scope: 'this_and_following' });
            }}
          >
            This and following events
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              if (!pendingRecurringEdit) return;
              const edit = pendingRecurringEdit;
              setPendingRecurringEdit(null);
              applyEventEdit.mutate({ edit, scope: 'all' });
            }}
          >
            All events
          </Button>
        </div>
      </Modal>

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
