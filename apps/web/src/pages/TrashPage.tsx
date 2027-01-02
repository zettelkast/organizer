import type { Calendar, RegistryEntity } from '@organizer/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Calendar as CalendarIcon,
  CheckSquare,
  FileText,
  FolderKanban,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useCalendars } from '../api/calendars.ts';
import { useApi } from '../api/context.tsx';
import { useDeleteEntityForever, useEmptyTrash, useTrash } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { activityKey, calendarsKey, entitiesKey, entityKey, trashKey } from '../api/keys.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button } from '../components/ui/button.tsx';
import { CalendarDot } from '../components/ui/calendar-dot.tsx';
import { ConfirmDialog } from '../components/ui/confirm.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { formatDateTime } from '../lib/dates.ts';
import { useDocumentTitle } from '../lib/document-title.ts';
import { showToast, showUpdateFailed, TOAST_MS } from '../lib/toast.ts';

const RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

function daysLeft(deletedAt: string | null): number {
  if (!deletedAt) return RETENTION_DAYS;
  const elapsed = Math.floor((Date.now() - new Date(deletedAt).getTime()) / DAY_MS);
  return Math.max(0, RETENTION_DAYS - Math.max(0, elapsed));
}

function formatTrashMeta(deletedBy: string | null, deletedAt: string | null): string {
  const who = deletedBy ? `Deleted by ${deletedBy.slice(0, 8)}` : 'Deleted';
  const when = deletedAt ? formatDateTime(deletedAt) : 'recently';
  const left = daysLeft(deletedAt);
  const daysLabel = `${left} ${left === 1 ? 'day' : 'days'} left`;
  return `${who} · ${when} · ${daysLabel}`;
}

function entityIcon(entity: RegistryEntity) {
  if (entity.isTask) return <CheckSquare className="size-4" aria-hidden="true" />;
  if (entity.event) return <CalendarIcon className="size-4" aria-hidden="true" />;
  if (entity.hasDoc) return <FileText className="size-4" aria-hidden="true" />;
  return <FolderKanban className="size-4" aria-hidden="true" />;
}

export function TrashPage() {
  useDocumentTitle('Trash');
  const { spaceId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const api = useApi();
  const qc = useQueryClient();
  const spaces = useSpaces();

  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmDeleteEntity, setConfirmDeleteEntity] = useState<RegistryEntity | null>(null);

  const selectedEntityId = searchParams.get('entity');
  const role = spaces.data?.find((s) => s.id === spaceId)?.role;
  const readOnly = role === 'viewer';
  const isOwner = role === 'owner';

  const trash = useTrash(spaceId);
  const calendars = useCalendars(spaceId);
  const emptyTrash = useEmptyTrash(spaceId);
  const deleteForever = useDeleteEntityForever(spaceId);

  const entities = useMemo(() => trash.data?.pages.flatMap((p) => p.items) ?? [], [trash.data]);
  const trashedCalendars = useMemo(
    () => (calendars.data?.calendars ?? []).filter((c) => c.deletedAt !== null),
    [calendars.data],
  );

  const invalidate = (entityId?: string) => {
    void qc.invalidateQueries({ queryKey: trashKey(spaceId) });
    void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
    void qc.invalidateQueries({ queryKey: activityKey(spaceId) });
    void qc.invalidateQueries({ queryKey: calendarsKey(spaceId) });
    if (entityId) void qc.invalidateQueries({ queryKey: entityKey(entityId) });
  };

  const redelete = useMutation({
    mutationFn: (entity: RegistryEntity) =>
      api.deleteEntity(entity.id, { baseVersion: entity.version }),
    onSuccess: (entity) => invalidate(entity.id),
    onError: () => showUpdateFailed(),
  });

  const restoreEntity = useMutation({
    mutationFn: (entity: RegistryEntity) =>
      api.restoreEntity(entity.id, { baseVersion: entity.version }),
    onSuccess: (restored) => {
      invalidate(restored.id);
      showToast(`Restored “${restored.title}”`, {
        duration: TOAST_MS,
        action: {
          label: 'Undo',
          onClick: () => redelete.mutate(restored),
        },
      });
    },
    onError: () => showUpdateFailed(),
  });

  const restoreCalendar = useMutation({
    mutationFn: (cal: Calendar) => api.request<void>('POST', `/api/calendars/${cal.id}/restore`),
    onSuccess: (_void, cal) => {
      invalidate();
      showToast(`Restored calendar “${cal.name}”`, { duration: TOAST_MS });
    },
    onError: () => showUpdateFailed(),
  });

  const setSelectedEntity = (id: string | null) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('entity', id);
        else next.delete('entity');
        return next;
      },
      { replace: true },
    );
  };

  const totalCount = entities.length + trashedCalendars.length;

  return (
    <Page width="wide">
      <PageHeader
        title="Trash"
        subtitle="Items in Trash are permanently removed after 30 days."
        actions={
          isOwner && totalCount > 0 ? (
            <Button variant="danger" size="sm" onClick={() => setConfirmEmpty(true)}>
              <Trash2 className="size-3.5" aria-hidden="true" />
              Empty trash
            </Button>
          ) : undefined
        }
      />

      {trash.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : trash.isError ? (
        <EmptyState
          title="Couldn’t load trash"
          description="Something went wrong while fetching trashed items."
          action={
            <Button variant="secondary" onClick={() => void trash.refetch()}>
              Retry
            </Button>
          }
        />
      ) : totalCount === 0 ? (
        <EmptyState
          icon={<Trash2 className="size-5" aria-hidden="true" />}
          title="Trash is empty"
          description="Deleted items and calendars appear here for 30 days before permanent removal."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {entities.length > 0 && (
            <section aria-labelledby="trash-entities-heading">
              <h2
                id="trash-entities-heading"
                className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase"
              >
                Entities ({entities.length})
              </h2>
              <ul className="flex flex-col divide-y divide-border rounded-xl border border-border-card bg-surface-raised">
                {entities.map((entity) => (
                  <li key={entity.id} className="p-1">
                    <EntityRow
                      icon={entityIcon(entity)}
                      title={entity.title}
                      selected={selectedEntityId === entity.id}
                      onClick={() => setSelectedEntity(entity.id)}
                      meta={formatTrashMeta(entity.deletedBy, entity.deletedAt)}
                      actions={
                        !readOnly ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={restoreEntity.isPending}
                              onClick={() => restoreEntity.mutate(entity)}
                            >
                              <RotateCcw className="size-3.5" aria-hidden="true" />
                              Restore
                            </Button>
                            {isOwner && (
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => setConfirmDeleteEntity(entity)}
                              >
                                Delete forever
                              </Button>
                            )}
                          </>
                        ) : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {trashedCalendars.length > 0 && (
            <section aria-labelledby="trash-calendars-heading">
              <h2
                id="trash-calendars-heading"
                className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase"
              >
                Calendars ({trashedCalendars.length})
              </h2>
              <ul className="flex flex-col divide-y divide-border rounded-xl border border-border-card bg-surface-raised">
                {trashedCalendars.map((cal) => (
                  <li key={cal.id} className="p-1">
                    <EntityRow
                      icon={<CalendarDot color={cal.color} size="md" />}
                      title={cal.name}
                      roleBadge="Calendar"
                      meta={formatTrashMeta(cal.deletedBy, cal.deletedAt)}
                      actions={
                        !readOnly ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={restoreCalendar.isPending}
                            onClick={() => restoreCalendar.mutate(cal)}
                          >
                            <RotateCcw className="size-3.5" aria-hidden="true" />
                            Restore
                          </Button>
                        ) : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {trash.hasNextPage && (
            <div className="flex justify-center pt-2">
              <Button
                variant="secondary"
                disabled={trash.isFetchingNextPage}
                onClick={() => void trash.fetchNextPage()}
              >
                {trash.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmEmpty}
        title="Empty trash?"
        description="Every item in Trash will be permanently deleted. This cannot be undone."
        confirmLabel="Empty trash"
        destructive
        pending={emptyTrash.isPending}
        onCancel={() => setConfirmEmpty(false)}
        onConfirm={() => {
          emptyTrash.mutate(undefined, {
            onSuccess: (res) => {
              setConfirmEmpty(false);
              showToast(`Permanently deleted ${res.deletedCount} items`, { duration: TOAST_MS });
            },
            onError: () => showUpdateFailed(),
          });
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteEntity)}
        title={`Delete “${confirmDeleteEntity?.title ?? ''}” forever?`}
        description="This item will be permanently removed and cannot be restored."
        confirmLabel="Delete forever"
        destructive
        pending={deleteForever.isPending}
        onCancel={() => setConfirmDeleteEntity(null)}
        onConfirm={() => {
          if (!confirmDeleteEntity) return;
          const target = confirmDeleteEntity;
          deleteForever.mutate(target.id, {
            onSuccess: () => {
              setConfirmDeleteEntity(null);
              showToast(`Permanently deleted “${target.title}”`, { duration: TOAST_MS });
            },
            onError: () => showUpdateFailed(),
          });
        }}
      />

      {selectedEntityId && (
        <EntityView
          entityId={selectedEntityId}
          spaceId={spaceId}
          mode="sheet"
          readOnly
          onClose={() => setSelectedEntity(null)}
          onExpand={() => void navigate(`/s/${spaceId}/e/${selectedEntityId}`)}
        />
      )}
    </Page>
  );
}
