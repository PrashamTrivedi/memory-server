/**
 * submit_feedback, driven by a real MCP client against the real migration.
 */
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, it, expect, vi } from 'vitest'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import { Client } from '@modelcontextprotocol/client'

import { createMCPMemoryServer, FULL_PROFILE, TOOLS_ONLY_PROFILE } from '../../src/mcp/server'

const REPORT = {
  tool: 'find_memories',
  severity: 'medium',
  task: 'Find memories by a phrase',
  what_happened: 'A quoted phrase returned nothing',
}

function feedbackDb(migrate = true) {
  const db = new DatabaseSync(':memory:')
  if (migrate) db.exec(readFileSync('migrations-feedback/0001_feedback_reports.sql', 'utf8'))
  const binding = {
    prepare: (sql: string) => ({
      bind: (...args: any[]) => ({ run: async () => db.prepare(sql).run(...args) }),
    }),
  }
  return { db, binding }
}

async function submit(FEEDBACK_DB: unknown, args: Record<string, unknown>, profile = FULL_PROFILE) {
  const server = createMCPMemoryServer({ FEEDBACK_DB } as any, profile)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  await Promise.all([server.connect(serverTransport as any), client.connect(clientTransport as any)])
  const result = await client.callTool({ name: 'submit_feedback', arguments: args })
  await client.close()
  return result
}

describe('submit_feedback', () => {
  it.each([['full', FULL_PROFILE], ['tools-only', TOOLS_ONLY_PROFILE]])(
    'stores a new report from the %s endpoint',
    async (_name, profile) => {
      const { db, binding } = feedbackDb()
      const result = await submit(binding, REPORT, profile)

      const rows = db.prepare('SELECT * FROM feedback_reports').all()
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        ...REPORT,
        id: (result.structuredContent as any).data.id,
        server: 'memory-server',
        server_version: '1.0.0',
        suggested_fix: null,
        status: 'new',
      })
      expect(rows[0]!.created_at).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/)
    }
  )

  it('rejects an incomplete report', async () => {
    const { db, binding } = feedbackDb()
    const result = await submit(binding, { ...REPORT, severity: 'urgent' })
    expect(result.isError).toBe(true)
    expect(db.prepare('SELECT * FROM feedback_reports').all()).toHaveLength(0)
  })

  it('tells the agent to move on when the report cannot be stored', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = await submit(feedbackDb(false).binding, REPORT)
    expect(result.isError).toBe(true)
    expect((result.content as any)[0].text).toContain('carry on')
    expect(JSON.stringify(result)).not.toContain('no such table')
    log.mockRestore()
  })
})
