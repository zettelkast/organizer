import type { ParaRole, QueryParams, SearchHit } from '@organizer/shared';
import {
  Archive,
  Calendar as CalendarIcon,
  CheckSquare,
  FileText,
  FolderKanban,
  Search as SearchIcon,
} from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useSearch } from '../api/entities.ts';
import { useSpaces } from '../api/hooks.ts';
import { EntityView } from '../components/entity/EntityView.tsx';
import { Page } from '../components/Page.tsx';
import { Button } from '../components/ui/button.tsx';
import { EmptyState, Skeleton } from '../components/ui/empty-state.tsx';
import { EntityRow } from '../components/ui/entity-row.tsx';
import { Checkbox, TextInput } from '../components/ui/field.tsx';
import { FilterBar, type ActiveFilterChip } from '../components/ui/filter-bar.tsx';
import { PageHeader } from '../components/ui/page-header.tsx';
import { Select } from '../components/ui/select.tsx';
import { formatDateTime } from '../lib/dates.ts';
import { useDocumentTitle } from '../lib/document-title.ts';

const ROLE_LABELS: Record<ParaRole, string> = {
  inbox: 'Inbox',
  project: 'Project',
  area: 'Area',
  resource: 'Resource',
};

const ROLE_OPTIONS = [
  { value: 'all', label: 'All roles' },
  { value: 'inbox', label: 'Inbox' },
  { value: 'project', label: 'Project' },
  { value: 'area', label: 'Area' },
  { value: 'resource', label: 'Resource' },
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatch(text: string, query: string): ReactNode {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (terms.length === 0) return text;
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi');
  const parts = text.split(pattern);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rounded bg-primary-soft px-0.5 text-on-primary-soft">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function hitIcon(hit: SearchHit) {
  if (hit.isTask) return <CheckSquare className="size-4" aria-hidden="true" />;
  if (hit.hasEvent) return <CalendarIcon className="size-4" aria-hidden="true" />;
  if (hit.hasDoc) return <FileText className="size-4" aria-hidden="true" />;
  return <FolderKanban className="size-4" aria-hidden="true" />;
}

export function SearchPage() {
  useDocumentTitle('Search');
  const { spaceId = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const spaces = useSpaces();

  const q = searchParams.get('q') ?? '';
  const isTask = searchParams.get('isTask') === 'true';
  const isEvent = searchParams.get('isEvent') === 'true';
  const hasDoc = searchParams.get('hasDoc') === 'true';
  const paraRole = (searchParams.get('paraRole') as ParaRole | null) ?? null;
  const includeArchived = searchParams.get('includeArchived') === 'true';
  const allSpaces = searchParams.get('allSpaces') === 'true';
  const selectedEntityId = searchParams.get('entity');

  const spaceMap = useMemo(() => {
    const map = new Map<string, { name: string; role: string }>();
    for (const s of spaces.data ?? []) map.set(s.id, { name: s.name, role: s.role });
    return map;
  }, [spaces.data]);

  const queryParams: QueryParams = useMemo(() => {
    const params: QueryParams = {};
    if (q.trim()) params.q = q.trim();
    if (!allSpaces && spaceId) params.spaceId = spaceId;
    if (paraRole) params.paraRole = paraRole;
    if (isTask) params.isTask = 'true';
    if (isEvent) params.hasEvent = 'true';
    if (hasDoc) params.hasDoc = 'true';
    if (includeArchived) params.includeArchived = 'true';
    return params;
  }, [q, allSpaces, spaceId, paraRole, isTask, isEvent, hasDoc, includeArchived]);

  const search = useSearch(queryParams, { enabled: q.trim().length > 0 });
  const hits = useMemo(() => search.data?.pages.flatMap((p) => p.items) ?? [], [search.data]);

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

  const clearFilters = () => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const k of [
          'isTask',
          'isEvent',
          'hasDoc',
          'paraRole',
          'includeArchived',
          'allSpaces',
        ]) {
          next.delete(k);
        }
        return next;
      },
      { replace: true },
    );
  };

  const activeChips: ActiveFilterChip[] = [];
  if (isTask) {
    activeChips.push({ id: 'isTask', label: 'Task', onRemove: () => updateParam('isTask', null) });
  }
  if (isEvent) {
    activeChips.push({
      id: 'isEvent',
      label: 'Event',
      onRemove: () => updateParam('isEvent', null),
    });
  }
  if (hasDoc) {
    activeChips.push({ id: 'hasDoc', label: 'Doc', onRemove: () => updateParam('hasDoc', null) });
  }
  if (paraRole) {
    activeChips.push({
      id: 'paraRole',
      label: 'Role',
      value: ROLE_LABELS[paraRole],
      onRemove: () => updateParam('paraRole', null),
    });
  }
  if (includeArchived) {
    activeChips.push({
      id: 'includeArchived',
      label: 'Include archived',
      onRemove: () => updateParam('includeArchived', null),
    });
  }
  if (allSpaces) {
    activeChips.push({
      id: 'allSpaces',
      label: 'All spaces',
      onRemove: () => updateParam('allSpaces', null),
    });
  }

  const selectedHit = hits.find((h) => h.id === selectedEntityId);
  const sheetSpaceId = selectedHit?.spaceId ?? spaceId;
  const sheetRole = spaceMap.get(sheetSpaceId)?.role;
  const readOnly = sheetRole === 'viewer';

  return (
    <Page width="wide">
      <PageHeader title="Search" subtitle="Search across entities, tasks, events, and documents." />

      <div className="flex flex-col gap-4">
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <TextInput
            type="search"
            aria-label="Search entities"
            placeholder="Search by title or content…"
            value={q}
            onChange={(e) => updateParam('q', e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-card bg-surface-raised p-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-sm text-ink">
              <Checkbox
                checked={isTask}
                onChange={(e) => updateParam('isTask', e.target.checked ? 'true' : null)}
              />
              <span>Task</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-ink">
              <Checkbox
                checked={isEvent}
                onChange={(e) => updateParam('isEvent', e.target.checked ? 'true' : null)}
              />
              <span>Event</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-ink">
              <Checkbox
                checked={hasDoc}
                onChange={(e) => updateParam('hasDoc', e.target.checked ? 'true' : null)}
              />
              <span>Doc</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-ink">
              <Checkbox
                checked={includeArchived}
                onChange={(e) => updateParam('includeArchived', e.target.checked ? 'true' : null)}
              />
              <span>Archive</span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-ink">
              <Checkbox
                checked={allSpaces}
                onChange={(e) => updateParam('allSpaces', e.target.checked ? 'true' : null)}
              />
              <span>All spaces</span>
            </label>
          </div>

          <div className="w-40">
            <Select
              aria-label="Filter by PARA role"
              value={paraRole ?? 'all'}
              options={ROLE_OPTIONS}
              onValueChange={(v) => updateParam('paraRole', v === 'all' ? null : v)}
            />
          </div>
        </div>

        {activeChips.length > 0 && <FilterBar filters={activeChips} onClearAll={clearFilters} />}

        {q.trim().length === 0 ? (
          <EmptyState
            icon={<SearchIcon className="size-5" aria-hidden="true" />}
            title="Start typing to search"
            description="Find tasks, events, documents, projects, areas, and resources."
          />
        ) : search.isPending ? (
          <div aria-busy="true" className="flex flex-col gap-2">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : search.isError ? (
          <EmptyState
            title="Couldn’t run search"
            description="Check your connection and try again."
            action={
              <Button variant="secondary" onClick={() => void search.refetch()}>
                Retry
              </Button>
            }
          />
        ) : hits.length === 0 ? (
          <EmptyState
            icon={<SearchIcon className="size-5" aria-hidden="true" />}
            title="No matches found"
            description={`No results for “${q.trim()}”. Try different keywords or clear filters.`}
          />
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted">
              {hits.length} {hits.length === 1 ? 'result' : 'results'}
              {search.hasNextPage ? '+' : ''}
            </p>
            <ul
              aria-label="Search results"
              className="flex flex-col divide-y divide-border rounded-xl border border-border-card bg-surface-raised"
            >
              {hits.map((hit) => {
                const spaceName = spaceMap.get(hit.spaceId)?.name;
                return (
                  <li key={hit.id} className="p-1">
                    <EntityRow
                      icon={hitIcon(hit)}
                      title={hit.title}
                      roleBadge={ROLE_LABELS[hit.paraRole]}
                      selected={selectedEntityId === hit.id}
                      onClick={() => updateParam('entity', hit.id)}
                      chips={
                        <>
                          {hit.archivedAt && (
                            <span className="inline-flex items-center gap-1 rounded bg-attention-soft px-1.5 py-0.5 text-[11px] font-medium text-attention-ink">
                              <Archive className="size-3" aria-hidden="true" />
                              Archived
                            </span>
                          )}
                          {allSpaces && spaceName && (
                            <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
                              {spaceName}
                            </span>
                          )}
                        </>
                      }
                      meta={formatDateTime(hit.updatedAt)}
                    />
                    <div className="px-10 pb-2 text-xs text-muted">
                      <span className="sr-only">Match: </span>
                      {hit.snippet ? highlightMatch(hit.snippet, q) : highlightMatch(hit.title, q)}
                    </div>
                  </li>
                );
              })}
            </ul>

            {search.hasNextPage && (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  disabled={search.isFetchingNextPage}
                  onClick={() => void search.fetchNextPage()}
                >
                  {search.isFetchingNextPage ? 'Loading…' : 'Load more'}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedEntityId && (
        <EntityView
          entityId={selectedEntityId}
          spaceId={sheetSpaceId}
          mode="sheet"
          readOnly={readOnly}
          onClose={() => updateParam('entity', null)}
          onExpand={() => void navigate(`/s/${sheetSpaceId}/e/${selectedEntityId}`)}
        />
      )}
    </Page>
  );
}
