'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, type Asset, type Page } from './api';

export function useAssetChoices(workspaceId: string, enabled = true) {
  const [open, setOpen] = useState(false);
  const query = useInfiniteQuery({
    queryKey: [workspaceId, 'assets', 'choices'],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api<Page<Asset>>('/workspaces/' + workspaceId + '/assets?offset=' + pageParam, { signal }),
    getNextPageParam: page => page.next_offset ?? undefined,
    enabled,
  });
  const { fetchNextPage, hasNextPage, isFetching, isError } = query;
  useEffect(() => {
    if (enabled && open && hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [enabled, open, hasNextPage, isFetching, isError, fetchNextPage]);
  const items = query.data?.pages.flatMap(page => page.items);
  return { items, error: query.error, setOpen, loading: query.isPending || !!(open && hasNextPage && !isError) };
}
