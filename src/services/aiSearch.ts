import type { Env } from '../index';
import type { Memory } from '../../types/index';

const FILE_SUFFIX = '.md';
const MAX_BYTES = 4 * 1024 * 1024 - 1024;
const DEFAULT_RETRIEVAL = 'hybrid' as const;

interface SearchHit {
  id: string;
  score: number;
}

function isEnabled(env: Env): boolean {
  return Boolean((env as any).AI_SEARCH);
}

function keyFor(id: string): string {
  return `${id}${FILE_SUFFIX}`;
}

function idFromKey(key: string): string {
  return key.endsWith(FILE_SUFFIX) ? key.slice(0, -FILE_SUFFIX.length) : key;
}

function buildBody(memory: Memory): string {
  const tagLine = memory.tags?.length ? `\n\nTags: ${memory.tags.join(', ')}` : '';
  const urlLine = memory.url ? `\n\nSource URL: ${memory.url}` : '';
  const body = `# ${memory.name}\n\n${memory.content}${urlLine}${tagLine}\n`;

  const enc = new TextEncoder();
  const bytes = enc.encode(body);
  if (bytes.length <= MAX_BYTES) return body;

  const truncated = enc.encode(body).slice(0, MAX_BYTES);
  return new TextDecoder().decode(truncated) + '\n\n...[truncated for AI Search 4MB limit]';
}

// Intentionally no metadata: the instance has no declared metadata schema and
// chunk results already carry `item.key` (= memory id). Scalar-only typing on
// AI Search rejected the original tags-array payload as invalid_metadata_format.

export const AiSearchService = {
  enabled: isEnabled,

  /** Never throws; returns whether the upload was accepted. */
  async indexMemory(env: Env, memory: Memory): Promise<boolean> {
    if (!isEnabled(env)) return false;
    try {
      const instance: any = (env as any).AI_SEARCH;
      const items = instance?.items;
      const key = keyFor(memory.id);
      const body = buildBody(memory);
      // Prefer bare `upload` (fire-and-forget) so callers don't block on
      // indexing. Fall back to `uploadAndPoll` if the binding only exposes
      // the polling variant.
      if (typeof items?.upload === 'function') {
        await items.upload(key, body);
      } else if (typeof items?.uploadAndPoll === 'function') {
        await items.uploadAndPoll(key, body);
      } else {
        return false;
      }
      return true;
    } catch (err) {
      console.error('[ai-search] index failed', memory.id, err);
      return false;
    }
  },

  async removeMemory(env: Env, id: string): Promise<void> {
    if (!isEnabled(env)) return;
    try {
      const instance: any = (env as any).AI_SEARCH;
      const items = instance?.items;
      if (!items) return;
      // delete() takes the item ID, not the filename, so resolve the key first.
      const key = keyFor(id);
      const { result } = await items.list({ key });
      for (const item of result ?? []) {
        if (item.key === key) await items.delete(item.id);
      }
    } catch (err) {
      console.error('[ai-search] remove failed', id, err);
    }
  },

  async searchMemories(
    env: Env,
    query: string,
    limit: number
  ): Promise<SearchHit[] | null> {
    if (!isEnabled(env)) return null;
    if (!query?.trim()) return null;
    try {
      const instance: any = (env as any).AI_SEARCH;
      if (typeof instance?.search !== 'function') return null;
      const result = await instance.search({
        messages: [{ role: 'user', content: query }],
        ai_search_options: {
          retrieval: {
            retrieval_type: DEFAULT_RETRIEVAL,
            max_num_results: Math.min(Math.max(limit * 3, 10), 50),
          },
        },
      });

      const chunks: any[] = result?.chunks || result?.data?.chunks || [];
      if (!Array.isArray(chunks) || chunks.length === 0) return [];

      // Collapse multi-chunk results to one hit per memory, keeping best score.
      const best = new Map<string, number>();
      for (const c of chunks) {
        const key = c?.item?.key || c?.key || c?.metadata?.memory_id;
        if (!key) continue;
        const id = idFromKey(String(key));
        const score = typeof c?.score === 'number' ? c.score : 0;
        const prev = best.get(id);
        if (prev === undefined || score > prev) best.set(id, score);
      }

      return Array.from(best.entries())
        .map(([id, score]) => ({ id, score }))
        .sort((a, b) => b.score - a.score);
    } catch (err) {
      console.error('[ai-search] search failed', err);
      return null;
    }
  },
};

export type { SearchHit };
