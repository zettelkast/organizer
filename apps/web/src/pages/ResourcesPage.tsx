import { ApiError, type RegistryEntity } from '@organizer/shared';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Folder, FolderTree, Link2, Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useApi } from '../api/context.tsx';
import { useCreateEntity, useEntities } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { entitiesKey } from '../api/keys.ts';
import { useEntityLinks } from '../api/links.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Breadcrumbs, type BreadcrumbItem } from '../components/ui/breadcrumbs.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { TextInput } from '../components/ui/field.tsx';
import { Select } from '../components/ui/select.tsx';
import { TreeNav, type TreeNavItem } from '../components/ui/tree-nav.tsx';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { PageHeader } from './PageHeader.tsx';

export function ResourcesPage() {
  const { spaceId = '', entityId: folderId } = useParams<{
    spaceId: string;
    entityId?: string;
  }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const api = useApi();
  const qc = useQueryClient();

  const spacesQuery = useSpaces();
  const isViewer = spacesQuery.data?.find((s) => s.id === spaceId)?.role === 'viewer';

  const resourcesQuery = useEntities(spaceId, { paraRole: 'resource' });
  const linksQuery = useEntityLinks(folderId, { enabled: Boolean(folderId) });
  const createEntity = useCreateEntity(spaceId);

  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const selectedEntityId = searchParams.get('entity');

  const resources = useMemo(
    () => resourcesQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [resourcesQuery.data],
  );

  const byId = useMemo(() => new Map(resources.map((r) => [r.id, r])), [resources]);
  const currentFolder = folderId ? (byId.get(folderId) ?? null) : null;

  const breadcrumbs = useMemo<BreadcrumbItem[]>(() => {
    const trail: BreadcrumbItem[] = [
      {
        label: 'Resources',
        onClick: folderId ? () => void navigate(`/s/${spaceId}/resources`) : undefined,
      },
    ];
    if (!currentFolder) return trail;
    const chain: RegistryEntity[] = [];
    const seen = new Set<string>();
    let cur: RegistryEntity | undefined = currentFolder;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    for (let i = 0; i < chain.length; i++) {
      const node = chain[i]!;
      const isLast = i === chain.length - 1;
      trail.push({
        label: node.title,
        onClick: isLast ? undefined : () => void navigate(`/s/${spaceId}/resources/${node.id}`),
      });
    }
    return trail;
  }, [byId, currentFolder, folderId, navigate, spaceId]);

  const treeItems = useMemo<TreeNavItem[]>(
    () =>
      resources.map((r) => ({
        id: r.id,
        parentId: r.parentId,
        label: r.title,
        icon: <Folder className="size-3.5" aria-hidden="true" />,
      })),
    [resources],
  );

  const childrenOfCurrent = useMemo(
    () => resources.filter((r) => (r.parentId ?? null) === (folderId ?? null)),
    [resources, folderId],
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

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    const title = newTitle.trim();
    if (!title) return;
    try {
      await createEntity.mutateAsync({
        title,
        paraRole: 'resource',
        parentId: folderId ?? null,
      });
      setNewTitle('');
      setCreating(false);
    } catch {
      showUpdateFailed();
    }
  };

  const handleReparent = async (item: RegistryEntity, nextParentId: string | null) => {
    if (isViewer) return;
    if ((item.parentId ?? null) === nextParentId) return;
    try {
      const moved = await api.moveEntity(item.id, {
        baseVersion: item.version,
        parentId: nextParentId,
      });
      void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
      showToast(nextParentId ? 'Moved resource' : 'Moved to top level', {
        action: {
          label: 'Undo',
          onClick: () => {
            void api
              .moveEntity(moved.id, {
                baseVersion: moved.version,
                parentId: item.parentId,
              })
              .then(() => qc.invalidateQueries({ queryKey: entitiesKey(spaceId) }))
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'cycle') {
        showToast('Cannot move a resource inside itself.', { tone: 'error' });
      } else if (err instanceof ApiError && err.code === 'folder_too_deep') {
        showToast('Maximum nesting depth reached.', { tone: 'error' });
      } else {
        showUpdateFailed();
      }
    }
  };

  const links = linksQuery.data?.links ?? [];

  return (
    <Page width="wide">
      <PageHeader
        before={folderId ? <Breadcrumbs items={breadcrumbs} /> : undefined}
        title={currentFolder ? currentFolder.title : 'Resources'}
        subtitle="Reference material and nested folders."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {currentFolder && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openEntity(currentFolder.id)}
              >
                Open details
              </Button>
            )}
            {!isViewer && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => setCreating((c) => !c)}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span>New Resource</span>
              </Button>
            )}
          </div>
        }
      />

      {!isViewer && creating && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          aria-label="Create resource"
          className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-border-card bg-surface-raised p-3"
        >
          <TextInput
            aria-label="Resource title"
            placeholder={
              currentFolder ? `New resource in ${currentFolder.title}…` : 'Resource name…'
            }
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="min-w-48 flex-1"
            autoFocus
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={createEntity.isPending || !newTitle.trim()}
          >
            Create
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setCreating(false)}>
            Cancel
          </Button>
        </form>
      )}

      {resourcesQuery.isPending ? (
        <div
          className="grid grid-cols-1 gap-4 md:grid-cols-[240px_1fr]"
          aria-label="Loading resources"
        >
          <Skeleton variant="rect" className="h-48" />
          <Skeleton variant="rect" className="h-48" />
        </div>
      ) : resources.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="size-5" aria-hidden="true" />}
          title="No resources yet"
          description={
            isViewer
              ? 'No resources have been added to this space.'
              : 'Create a resource to organize reference notes and nested folders.'
          }
          action={
            !isViewer && !creating ? (
              <Button type="button" variant="primary" size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-4" aria-hidden="true" />
                <span>New Resource</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[240px_1fr]">
          <aside className="rounded-xl border border-border-card bg-surface-raised p-3">
            <div className="mb-2 flex items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wide text-muted">
              <FolderTree className="size-3.5" aria-hidden="true" />
              <span>Hierarchy</span>
            </div>
            <TreeNav
              label="Resources tree"
              items={treeItems}
              selectedId={folderId ?? null}
              defaultExpandedIds={folderId ? [folderId] : []}
              onSelect={(id) => void navigate(`/s/${spaceId}/resources/${id}`)}
            />
          </aside>

          <div className="flex flex-col gap-5">
            {currentFolder && !isViewer && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-card bg-surface-raised px-3 py-2.5 text-sm">
                <span className="text-xs font-medium text-muted">Parent folder:</span>
                <Select
                  compact
                  aria-label="Move resource to parent"
                  value={currentFolder.parentId ?? '__root__'}
                  onValueChange={(val) =>
                    void handleReparent(currentFolder, val === '__root__' ? null : val)
                  }
                  options={[
                    { value: '__root__', label: 'Top level' },
                    ...resources
                      .filter((r) => r.id !== currentFolder.id)
                      .map((r) => ({ value: r.id, label: r.title })),
                  ]}
                />
              </div>
            )}

            <section aria-label="Resources list">
              {childrenOfCurrent.length === 0 ? (
                <EmptyState
                  icon={<Folder className="size-5" aria-hidden="true" />}
                  title="No nested resources"
                  description="Add a sub-resource or select another folder from the tree."
                />
              ) : (
                <div className="flex flex-col divide-y divide-border/60 rounded-xl border border-border-card bg-surface-raised">
                  {childrenOfCurrent.map((item) => (
                    <EntityRow
                      key={item.id}
                      icon={<BookOpen className="size-4 text-primary" aria-hidden="true" />}
                      title={item.title}
                      onClick={() => openEntity(item.id)}
                      actions={
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void navigate(`/s/${spaceId}/resources/${item.id}`)}
                        >
                          Open folder
                        </Button>
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            {currentFolder && links.length > 0 && (
              <section
                aria-label="Linked items"
                className="rounded-xl border border-border-card bg-surface-raised p-4"
              >
                <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-heading">
                  <Link2 className="size-4 text-muted" aria-hidden="true" />
                  <span>Linked items</span>
                </h2>
                <div className="flex flex-col divide-y divide-border/60">
                  {links.map((link) => {
                    const otherId =
                      link.sourceId === currentFolder.id ? link.targetId : link.sourceId;
                    const known = byId.get(otherId);
                    return (
                      <EntityRow
                        key={link.id}
                        title={known?.title ?? otherId.slice(0, 8)}
                        onClick={() => openEntity(otherId)}
                      />
                    );
                  })}
                </div>
              </section>
            )}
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
