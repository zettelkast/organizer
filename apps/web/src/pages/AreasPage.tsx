import type { ColumnSlot, RegistryEntity } from '@organizer/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeftRight, ArrowUp, CheckSquare, Layers, Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useApi } from '../api/context.tsx';
import { useCreateEntity, useEntities } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { entitiesKey } from '../api/keys.ts';
import { useSpaceTaskInstances, useTaskStatuses } from '../api/tasks.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button, IconButton } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityCard } from '../components/ui/entity-card.tsx';
import { TextInput } from '../components/ui/field.tsx';
import { showToast, showUpdateFailed } from '../lib/toast.ts';
import { PageHeader } from './PageHeader.tsx';

function sortByPosition(list: RegistryEntity[]): RegistryEntity[] {
  return [...list].sort(
    (a, b) => a.position.localeCompare(b.position) || a.title.localeCompare(b.title),
  );
}

function positionBetween(prev?: string, next?: string): string {
  if (!prev && !next) return 'a0';
  if (!prev && next) return `${next.slice(0, -1) || 'a'}0`;
  if (prev && !next) return `${prev}z`;
  return `${prev}m`;
}

export function AreasPage() {
  const { spaceId = '' } = useParams<{ spaceId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const api = useApi();
  const qc = useQueryClient();

  const spacesQuery = useSpaces();
  const isViewer = spacesQuery.data?.find((s) => s.id === spaceId)?.role === 'viewer';

  const areasQuery = useEntities(spaceId, { paraRole: 'area' });
  const statusesQuery = useTaskStatuses(spaceId);
  const instancesQuery = useSpaceTaskInstances(spaceId);
  const createEntity = useCreateEntity(spaceId);

  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const selectedEntityId = searchParams.get('entity');

  const openTaskCountByEntity = useMemo(() => {
    const statusById = new Map((statusesQuery.data?.statuses ?? []).map((s) => [s.id, s.category]));
    const counts = new Map<string, number>();
    const instances = instancesQuery.data?.pages.flatMap((p) => p.items) ?? [];
    for (const inst of instances) {
      const cat = inst.status?.category ?? statusById.get(inst.statusId);
      if (cat === 'open' || cat === 'in_progress' || !cat) {
        counts.set(inst.entityId, (counts.get(inst.entityId) ?? 0) + 1);
      }
    }
    return counts;
  }, [statusesQuery.data, instancesQuery.data]);

  const areas = useMemo(
    () => areasQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [areasQuery.data],
  );

  const leftCol = useMemo(() => sortByPosition(areas.filter((a) => a.column === 0)), [areas]);
  const rightCol = useMemo(() => sortByPosition(areas.filter((a) => a.column === 1)), [areas]);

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
    const targetColumn: ColumnSlot = leftCol.length <= rightCol.length ? 0 : 1;
    try {
      await createEntity.mutateAsync({
        title,
        paraRole: 'area',
        column: targetColumn,
      });
      setNewTitle('');
      setCreating(false);
    } catch {
      showUpdateFailed();
    }
  };

  const handleMoveColumn = async (area: RegistryEntity) => {
    const nextColumn: ColumnSlot = area.column === 0 ? 1 : 0;
    try {
      const moved = await api.moveEntity(area.id, {
        baseVersion: area.version,
        column: nextColumn,
      });
      void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
      showToast(`Moved to ${nextColumn === 0 ? 'left' : 'right'} column`, {
        action: {
          label: 'Undo',
          onClick: () => {
            void api
              .moveEntity(moved.id, { baseVersion: moved.version, column: area.column })
              .then(() => qc.invalidateQueries({ queryKey: entitiesKey(spaceId) }))
              .catch(() => showUpdateFailed());
          },
        },
      });
    } catch {
      showUpdateFailed();
    }
  };

  const handleReorder = async (
    area: RegistryEntity,
    colItems: RegistryEntity[],
    index: number,
    direction: -1 | 1,
  ) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= colItems.length) return;
    const prev =
      direction === -1 ? colItems[targetIndex - 1]?.position : colItems[targetIndex]?.position;
    const next =
      direction === -1 ? colItems[targetIndex]?.position : colItems[targetIndex + 1]?.position;
    const newPosition = positionBetween(prev, next);
    try {
      await api.moveEntity(area.id, {
        baseVersion: area.version,
        position: newPosition,
      });
      void qc.invalidateQueries({ queryKey: entitiesKey(spaceId) });
    } catch {
      showUpdateFailed();
    }
  };

  const renderColumn = (colItems: RegistryEntity[], colIndex: ColumnSlot) => (
    <div data-testid={`areas-col-${colIndex}`} className="flex flex-col gap-3">
      {colItems.map((area, idx) => {
        const openTasks = openTaskCountByEntity.get(area.id) ?? 0;
        return (
          <EntityCard
            key={area.id}
            icon={<Layers className="size-4 text-primary" aria-hidden="true" />}
            title={area.title}
            description={area.description || undefined}
            meta={
              openTasks > 0 ? (
                <span className="inline-flex items-center gap-1">
                  <CheckSquare className="size-3.5" aria-hidden="true" />
                  <span>
                    {openTasks} open task{openTasks === 1 ? '' : 's'}
                  </span>
                </span>
              ) : undefined
            }
            footer={
              !isViewer ? (
                <div className="flex w-full items-center justify-end gap-1">
                  <IconButton
                    aria-label={`Move ${area.title} up`}
                    disabled={idx === 0}
                    onClick={() => void handleReorder(area, colItems, idx, -1)}
                  >
                    <ArrowUp className="size-3.5" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    aria-label={`Move ${area.title} down`}
                    disabled={idx === colItems.length - 1}
                    onClick={() => void handleReorder(area, colItems, idx, 1)}
                  >
                    <ArrowDown className="size-3.5" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    aria-label={`Switch column for ${area.title}`}
                    onClick={() => void handleMoveColumn(area)}
                  >
                    <ArrowLeftRight className="size-3.5" aria-hidden="true" />
                  </IconButton>
                </div>
              ) : undefined
            }
            onClick={() => openEntity(area.id)}
          />
        );
      })}
    </div>
  );

  return (
    <Page width="wide">
      <PageHeader
        title="Areas"
        subtitle="Ongoing responsibilities to maintain over time."
        actions={
          !isViewer ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setCreating((c) => !c)}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>New Area</span>
            </Button>
          ) : undefined
        }
      />

      {!isViewer && creating && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          aria-label="Create area"
          className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-border-card bg-surface-raised p-3"
        >
          <TextInput
            aria-label="Area title"
            placeholder="Area name…"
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

      {areasQuery.isPending ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Loading areas">
          <Skeleton variant="rect" className="h-32" />
          <Skeleton variant="rect" className="h-32" />
        </div>
      ) : areas.length === 0 ? (
        <EmptyState
          icon={<Layers className="size-5" aria-hidden="true" />}
          title="No areas yet"
          description={
            isViewer
              ? 'No areas have been created in this space.'
              : 'Create an area for an ongoing responsibility like Health, Finance, or Engineering.'
          }
          action={
            !isViewer && !creating ? (
              <Button type="button" variant="primary" size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-4" aria-hidden="true" />
                <span>New Area</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {renderColumn(leftCol, 0)}
          {renderColumn(rightCol, 1)}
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
