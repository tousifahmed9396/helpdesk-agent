import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const DB_PATH = process.env.TICKET_DB || path.resolve('data/tickets.db');
const DEFAULT_STATUS_URL =
  process.env.STATUS_URL || 'https://httpbin.org/bearer';
const DEFAULT_STATUS_TOKEN = process.env.STATUS_TOKEN || 'demo-token';

function ensureDb(): DatabaseSync {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(
    'CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY, title TEXT, status TEXT, assignee TEXT)'
  );
  return db;
}

function lookupTicket(ticketId: number) {
  const db = ensureDb();
  try {
    const row = db
      .prepare('SELECT id, title, status, assignee FROM tickets WHERE id = ?')
      .get(ticketId) as
      | { id: number; title: string; status: string; assignee: string }
      | undefined;
    if (!row) {
      return { error: `ticket ${ticketId} not found`, attempts: 1 };
    }
    return { ...row, attempts: 1 };
  } finally {
    db.close();
  }
}

interface ServiceAttemptLog {
  attempt: number;
  statusCode?: number;
  outcome: 'success' | 'client_error' | 'server_error' | 'network_error';
  delayMs: number;
  message: string;
}

async function serviceStatus(
  url: string,
  token: string,
  attempts = 3,
  baseDelaySec = 0.25
): Promise<{
  result: Record<string, unknown>;
  attempts: number;
  logs: ServiceAttemptLog[];
}> {
  let lastError = 'unknown error';
  const logs: ServiceAttemptLog[] = [];

  for (let i = 0; i < attempts; i++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status < 500) {
        if (res.status >= 400) {
          logs.push({
            attempt: i + 1,
            statusCode: res.status,
            outcome: 'client_error',
            delayMs: 0,
            message: `HTTP ${res.status} (4xx not retried)`,
          });
          return {
            result: { error: `client error ${res.status}` },
            attempts: i + 1,
            logs,
          };
        }
        const data = await res.json().catch(() => ({ ok: true }));
        logs.push({
          attempt: i + 1,
          statusCode: res.status,
          outcome: 'success',
          delayMs: 0,
          message: `HTTP ${res.status} OK`,
        });
        return {
          result: { ok: true, data },
          attempts: i + 1,
          logs,
        };
      }

      lastError = `server error ${res.status}`;
      const waitMs = Math.round(baseDelaySec * 1000 * 2 ** i);
      logs.push({
        attempt: i + 1,
        statusCode: res.status,
        outcome: 'server_error',
        delayMs: i < attempts - 1 ? waitMs : 0,
        message:
          i < attempts - 1
            ? `HTTP ${res.status} — retrying with ${waitMs}ms backoff`
            : `HTTP ${res.status} — max attempts reached`,
      });
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      const waitMs = Math.round(baseDelaySec * 1000 * 2 ** i);
      logs.push({
        attempt: i + 1,
        outcome: 'network_error',
        delayMs: i < attempts - 1 ? waitMs : 0,
        message:
          i < attempts - 1
            ? `${lastError} — retrying with ${waitMs}ms backoff`
            : `${lastError} — max attempts reached`,
      });
    }

    if (i < attempts - 1) {
      const waitMs = Math.round(baseDelaySec * 1000 * 2 ** i);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  return {
    result: { error: `failed after ${attempts} attempts: ${lastError}` },
    attempts,
    logs,
  };
}

const server = new McpServer({
  name: 'helpdesk-tools',
  version: '1.0.0',
});

server.registerTool(
  'get_ticket',
  {
    description: 'Look up a helpdesk ticket by its numeric id in SQLite.',
    inputSchema: {
      ticket_id: z.number().int().describe('Numeric helpdesk ticket ID'),
    },
  },
  async ({ ticket_id }) => {
    const out = lookupTicket(ticket_id);
    return {
      content: [{ type: 'text', text: JSON.stringify(out) }],
    };
  }
);

server.registerTool(
  'check_service',
  {
    description:
      'Check an authenticated REST service status with exponential-backoff retry on 5xx/network errors and no retry on 4xx.',
    inputSchema: {
      url: z
        .string()
        .optional()
        .describe('Target status URL (defaults to STATUS_URL or https://httpbin.org/bearer)'),
      token: z
        .string()
        .optional()
        .describe('Bearer token (defaults to STATUS_TOKEN or demo-token)'),
      attempts: z
        .number()
        .int()
        .min(1)
        .max(5)
        .optional()
        .describe('Maximum retry attempts (default 3)'),
      baseDelay: z
        .number()
        .min(0.05)
        .max(2)
        .optional()
        .describe('Base exponential backoff delay in seconds (default 0.25)'),
    },
  },
  async ({ url, token, attempts = 3, baseDelay = 0.25 }) => {
    const targetUrl = url || DEFAULT_STATUS_URL;
    const authToken = token || DEFAULT_STATUS_TOKEN;
    const out = await serviceStatus(targetUrl, authToken, attempts, baseDelay);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ url: targetUrl, ...out }),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('MCP server fatal error:', err);
  process.exit(1);
});
