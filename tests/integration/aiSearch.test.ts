import { describe, it, expect, vi } from 'vitest';

vi.mock('../../src/services/temporaryMemory', () => ({
  TemporaryMemoryService: { search: vi.fn().mockResolvedValue([]) },
}));

import { AiSearchService } from '../../src/services/aiSearch';
import { handleFindMemories } from '../../src/mcp/tools/search';

const row = (id: string, updated_at = 1) => ({ id, name: id, content: id, url: null, created_at: 1, updated_at });

/** D1 stub: FTS returns `fts`; ID lookups return whichever of `all` were asked for. */
function makeDb(fts: string[], all: string[]) {
  return {
    prepare: (sql: string) => ({
      bind: (...args: any[]) => ({
        all: async () => {
          if (sql.includes('memories_fts')) return { results: fts.map(id => row(id)) };
          if (sql.includes('WHERE id IN')) return { results: all.filter(id => args.includes(id)).map(id => row(id)) };
          return { results: [] };
        },
        first: async () => ({ count: fts.length }),
      }),
    }),
  };
}

const chunks = (...ids: string[]) => ({
  chunks: ids.map((id, i) => ({ score: 1 - i / 10, item: { key: `${id}.md` } })),
});

async function findIds(env: any, args: any = { query: 'x' }) {
  const result = await handleFindMemories(env, args);
  return result.structuredContent.data.memories.map((m: any) => m.id);
}

describe('find_memories with AI Search', () => {
  it('ranks AI Search hits first and keeps D1 matches the index missed', async () => {
    const env = {
      DB: makeDb(['a', 'unindexed'], ['a', 'semantic', 'unindexed']),
      AI_SEARCH: { search: async () => chunks('semantic', 'a', 'orphan') },
    };
    expect(await findIds(env)).toEqual(['semantic', 'a', 'unindexed']);
  });

  it('keeps D1 matches when no AI Search hit carries the requested tag', async () => {
    const env = {
      DB: makeDb(['tagged'], ['other', 'tagged']),
      AI_SEARCH: { search: async () => chunks('other') },
    };
    expect(await findIds(env, { query: 'x', tags: ['t'] })).toEqual(['tagged']);
  });

  it('uses D1 when AI Search is absent or fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const DB = makeDb(['a'], ['a']);
    expect(await findIds({ DB })).toEqual(['a']);
    expect(await findIds({ DB, AI_SEARCH: { search: async () => { throw new Error('down'); } } })).toEqual(['a']);
  });
});

describe('AiSearchService', () => {
  it('never asks for more than the 50 results the API allows', async () => {
    const search = vi.fn().mockResolvedValue({ chunks: [] });
    await AiSearchService.searchMemories({ AI_SEARCH: { search } } as any, 'x', 100);
    expect(search.mock.calls[0][0].ai_search_options.retrieval.max_num_results).toBe(50);
  });

  it('deletes by item ID, resolved from the memory key', async () => {
    const items = {
      list: vi.fn().mockResolvedValue({ result: [{ id: 'item-1', key: 'mem.md' }] }),
      delete: vi.fn(),
    };
    await AiSearchService.removeMemory({ AI_SEARCH: { items } } as any, 'mem');
    expect(items.list).toHaveBeenCalledWith({ key: 'mem.md' });
    expect(items.delete).toHaveBeenCalledWith('item-1');
  });

  it('reports a failed upload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const items = { upload: vi.fn().mockRejectedValue(new Error('nope')) };
    expect(await AiSearchService.indexMemory({ AI_SEARCH: { items } } as any, { id: 'm', name: 'm', content: '' } as any)).toBe(false);
  });
});
