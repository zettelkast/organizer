import type { ParaRole, RegistryEntity } from '@organizer/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  Calendar as CalendarIcon,
  CheckSquare,
  FileText,
  FolderKanban,
} from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useApi } from '../api/context.tsx';
import { useArchive } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { activityKey, archiveKey, entitiesKey, entityKey } from '../api/keys.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { formatDateTime } from '../lib/dates.ts';
import { useDocumentTitle } from '../lib/document-title.ts';
import { showToast, showUpdateFailed, TOAST_MS } from '../lib/toast.ts';

const ROLE_ORDER: ParaRole[] = ['project', 'area', 'resource', 'inbox'];

const GROUP_LABELS: Record<ParaRole, string> = {
  project: 'Projects',
  area: 'Areas',
  resource: 'Resources',
  inbox: 'Inbox',
};

function entityIcon(entity: RegistryEntity) {
  if (entity.isTask) return <CheckSquare className="size-4" aria-hidden="true" />;
  if (entity.event) return <CalendarIcon className="size-4" aria-hidden="true" />;
  if (entity.hasDoc) return <FileText className="size-4" aria-hidden="true" />;
  return <FolderKanban className="size-4" aria-hidden="true" />;
}

export function ArchivePage() {
  useDocumentTitle('Archive');
  const { spaceId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const api = useApi();
  const qc = useQueryClient();
  const spaces = useSpaces();

  const selectedEntityId = searchParams.get('entity');
  const role = spaces.data?.find((s) => s.id === spaceId)?.role;
  const readOnly = role === 'viewer';

  const archive = useArchive(spaceId);
  const items = useMemo(() => archive.data?.pages.flatMap((p) => p.items) ?? [], [archive.data]);

  const grouped = useMemo(() => {
    const map = new Map<ParaRole, RegistryEntity[]>();
    for (const r of ROLE_ORDER) map.set(r, []);
    for (const item of items) {
      map.get(item.paraRole)?.push(item);
    }
    return ROLE_ORDER.map((r) => ({ role: r, items: map.get(r) ?? [] })).filter(
      (g) => g.items.length > 0,
    );
  }, [items]);

  const invalidate = (entityId: string) => {
    void qc.invalidateQueries({ queryKey: archiveKey(spaceId) });
    void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
    void qc.invalidateQueries({ queryKey: activityKey(spaceId) });
    void qc.invalidateQueries({ queryKey: entityKey(entityId) });
  };

  const rearchive = useMutation({
    mutationFn: (entity: RegistryEntity) =>
      api.archiveEntity(entity.id, { baseVersion: entity.version }),
    onSuccess: (entity) => {
      invalidate(entity.id);
    },
    onError: () => showUpdateFailed(),
  });

  const unarchive = useMutation({
    mutationFn: (entity: RegistryEntity) =>
      api.unarchiveEntity(entity.id, { baseVersion: entity.version }),
    onSuccess: (unarchived) => {
      invalidate(unarchived.id);
      showToast(`Unarchived “${unarchived.title}”`, {
        duration: TOAST_MS,
        action: {
          label: 'Undo',
          onClick: () => rearchive.mutate(unarchived),
        },
      });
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

  return (
    <Page width="wide">
      <PageHeader
        title="Archive"
        subtitle="Archived items are kept out of active views. Preview them or unarchive anytime."
      />

      {archive.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : archive.isError ? (
        <EmptyState
          title="Couldn’t load archive"
          description="Something went wrong while fetching archived items."
          action={
            <Button variant="secondary" onClick={() => void archive.refetch()}>
              Retry
            </Button>
          }
        />
      ) : grouped.length === 0 ? (
        <EmptyState
          icon={<Archive className="size-5" aria-hidden="true" />}
          title="Archive is empty"
          description="Items you archive will be grouped here for reference."
        />
      ) : (
        <div className="flex flex-col gap-6">
          {grouped.map((group) => (
            <section key={group.role} aria-labelledby={`archive-group-${group.role}`}>
              <h2
                id={`archive-group-${group.role}`}
                className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase"
              >
                {GROUP_LABELS[group.role]} ({group.items.length})
              </h2>
              <ul className="flex flex-col divide-y divide-border rounded-xl border border-border-card bg-surface-raised">
                {group.items.map((entity) => (
                  <li key={entity.id} className="p-1">
                    <EntityRow
                      icon={entityIcon(entity)}
                      title={entity.title}
                      selected={selectedEntityId === entity.id}
                      onClick={() => setSelectedEntity(entity.id)}
                      meta={
                        entity.archivedAt
                          ? `Archived ${formatDateTime(entity.archivedAt)}`
                          : undefined
                      }
                      actions={
                        !readOnly ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={unarchive.isPending}
                            onClick={() => unarchive.mutate(entity)}
                          >
                            <ArchiveRestore className="size-3.5" aria-hidden="true" />
                            Unarchive
                          </Button>
                        ) : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {archive.hasNextPage && (
            <div className="flex justify-center pt-2">
              <Button
                variant="secondary"
                disabled={archive.isFetchingNextPage}
                onClick={() => void archive.fetchNextPage()}
              >
                {archive.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </div>
      )}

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
