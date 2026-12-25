import { Context } from 'hono';
import type { Env } from '../index';
import type { Memory, MemoryRow } from '../../types/index';
import { AiSearchService } from '../services/aiSearch';

/**
 * POST /api/admin/ai-search/backfill?limit=50&offset=0
 * Re-indexes a page of permanent memories from D1 into the AI Search instance.
 * Idempotent — upload overwrites existing items by key.
 * Call repeatedly with rising offset until `has_more` is false.
 */
export async function backfillAiSearch(c: Context<{ Bindings: Env }>) {
  if (!AiSearchService.enabled(c.env)) {
    return c.json(
      { success: false, error: 'AI_SEARCH binding not configured on this worker' },
      400 as any
    );
  }

  // D1 allows at most 100 bound parameters per query.
  const limit = Math.min(parseInt(c.req.query('limit') || '50'), 100);
  const offset = parseInt(c.req.query('offset') || '0');

  const [pageResult, countResult] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, name, content, url, created_at, updated_at
       FROM memories
       ORDER BY created_at ASC
       LIMIT ? OFFSET ?`
    )
      .bind(limit, offset)
      .all<MemoryRow>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS count FROM memories`).first<{ count: number }>(),
  ]);

  const rows = pageResult.results || [];
  const total = countResult?.count || 0;

  if (rows.length === 0) {
    return c.json({
      success: true,
      data: { indexed: 0, total, offset, has_more: false },
    });
  }

  const ids = rows.map(r => r.id);
  const placeholders = ids.map(() => '?').join(',');
  const tagRows = await c.env.DB.prepare(
    `SELECT mt.memory_id, t.name
     FROM memory_tags mt
     JOIN tags t ON t.id = mt.tag_id
     WHERE mt.memory_id IN (${placeholders})`
  )
    .bind(...ids)
    .all<{ memory_id: string; name: string }>();

  const tagMap = new Map<string, string[]>();
  for (const r of tagRows.results || []) {
    const list = tagMap.get(r.memory_id) || [];
    list.push(r.name);
    tagMap.set(r.memory_id, list);
  }

  const failures: { id: string; error: string }[] = [];
  let indexed = 0;

  for (const row of rows) {
    const memory: Memory = {
      id: row.id,
      name: row.name,
      content: row.content,
      url: row.url || undefined,
      tags: tagMap.get(row.id) || [],
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
    if (await AiSearchService.indexMemory(c.env, memory)) {
      indexed += 1;
    } else {
      failures.push({ id: row.id, error: 'upload failed, see worker logs' });
    }
  }

  const nextOffset = offset + rows.length;
  return c.json({
    success: true,
    data: {
      indexed,
      failed: failures.length,
      failures: failures.slice(0, 10),
      offset,
      next_offset: nextOffset,
      total,
      has_more: nextOffset < total,
    },
  });
}
