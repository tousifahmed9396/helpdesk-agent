import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { RunnableConfig } from '@langchain/core/runnables';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import JSZip from 'jszip';

const PORT = 3000;
const DB_PATH = process.env.TICKET_DB || path.resolve('data/tickets.db');
const DEFAULT_STATUS_URL = process.env.STATUS_URL || 'https://httpbin.org/bearer';
const DEFAULT_STATUS_TOKEN = process.env.STATUS_TOKEN || 'demo-token';
const DOCS_DIR = path.resolve('docs');
const GOLDEN_PATH = path.resolve('tests/golden/classify.json');

const CATEGORIES = ['access', 'network', 'hardware', 'other'] as const;
type Category = (typeof CATEGORIES)[number];

const HANDLER_GUIDANCE: Record<Category, string> = {
  access: 'Focus on account, password and permission issues.',
  network: 'Focus on Wi-Fi, VPN and connectivity issues.',
  hardware: 'Focus on laptops, peripherals and device faults.',
  other: 'Handle general requests and ask for missing details.',
};

const EXPERIMENT_QUESTIONS: Array<{ question: string; expected: string }> = [
  { question: 'How do I reset my VPN password?', expected: 'vpn_policy' },
  { question: 'Why does my VPN disconnect every 10 minutes?', expected: 'vpn_policy' },
  { question: 'How often must corporate passwords be changed?', expected: 'password_policy' },
  { question: 'My account is locked after failed login attempts, what do I do?', expected: 'password_policy' },
  { question: 'I cannot log in to email after resetting my SSO password', expected: 'password_policy' },
  { question: 'What should I do if my laptop battery is swollen?', expected: 'laptop_policy' },
  { question: 'When am I eligible for a standard laptop hardware refresh?', expected: 'laptop_policy' },
  { question: 'How do I fix a Certificate Not Trusted error on Corp-Secure Wi-Fi?', expected: 'wifi_guide' },
  { question: 'Where do visitors get a guest Wi-Fi sponsor code?', expected: 'wifi_guide' },
  { question: 'Which developer IDEs are pre-approved without a ticket?', expected: 'software_requests' },
  { question: 'How long does a new vendor security review take for software?', expected: 'software_requests' },
  { question: 'What happens to unused paid software seats after 60 days?', expected: 'software_requests' },
  { question: 'What is the initial response SLA for a P1 critical outage?', expected: 'incident_process' },
  { question: 'When does a waiting_on_user ticket auto-close?', expected: 'incident_process' },
  { question: 'How do I escalate a P2 ticket that missed its 2-hour SLA?', expected: 'incident_process' },
];

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in the Settings > Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function ensureDatabase(): DatabaseSync {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(
    'CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY, title TEXT, status TEXT, assignee TEXT)'
  );
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM tickets').get() as {
    cnt: number;
  };
  if (countRow.cnt === 0) {
    seedDatabase(db);
  }
  return db;
}

function seedDatabase(db: DatabaseSync) {
  db.exec('DROP TABLE IF EXISTS tickets');
  db.exec(
    'CREATE TABLE tickets (id INTEGER PRIMARY KEY, title TEXT, status TEXT, assignee TEXT)'
  );
  const insert = db.prepare(
    'INSERT INTO tickets (id, title, status, assignee) VALUES (?, ?, ?, ?)'
  );
  const rows: Array<[number, string, string, string]> = [
    [1, 'Cannot log in after password reset', 'open', 'asha'],
    [2, 'VPN drops every 10 minutes', 'in_progress', 'ravi'],
    [3, 'Laptop battery swollen', 'closed', 'meena'],
    [4, 'Corp-Secure Wi-Fi asks for password on macOS', 'open', 'ravi'],
    [5, 'Requesting GitHub Copilot license seat', 'in_progress', 'asha'],
  ];
  for (const row of rows) {
    insert.run(...row);
  }
}

function lookupTicket(ticketId: number) {
  const db = ensureDatabase();
  try {
    const row = db
      .prepare('SELECT id, title, status, assignee FROM tickets WHERE id = ?')
      .get(ticketId) as
      | { id: number; title: string; status: string; assignee: string }
      | undefined;
    if (!row) {
      return { error: `ticket ${ticketId} not found` };
    }
    return row;
  } finally {
    db.close();
  }
}

export function chunkWords(text: string, size: number, overlap: number): string[] {
  if (size <= 0) throw new Error('size must be positive');
  if (overlap < 0 || overlap >= size) {
    throw new Error('overlap must be >= 0 and < size');
  }
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const step = size - overlap;
  const chunks: string[] = [];
  const limit = Math.max(words.length - overlap, 1);
  for (let i = 0; i < limit; i += step) {
    chunks.push(words.slice(i, i + size).join(' '));
  }
  return chunks;
}

function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
    (w) => w.length > 1
  );
}

function lexicalScore(query: string, chunk: string, idf: Map<string, number>): number {
  const qTerms = new Set(tokenize(query));
  const cTokens = tokenize(chunk);
  if (cTokens.length === 0 || qTerms.size === 0) return 0;
  const tf = new Map<string, number>();
  for (const t of cTokens) {
    tf.set(t, (tf.get(t) || 0) + 1);
  }
  let score = 0;
  for (const term of qTerms) {
    const count = tf.get(term) || 0;
    if (count > 0) {
      const termIdf = idf.get(term) || 1;
      score += ((count * 2.2) / (count + 1.2 * (0.25 + 0.75 * (cTokens.length / 120)))) * termIdf;
    }
  }
  return score;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function loadPolicyDocs(): Array<{ name: string; filename: string; content: string; words: number }> {
  if (!fs.existsSync(DOCS_DIR)) return [];
  const files = fs
    .readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort();
  return files.map((filename) => {
    const content = fs.readFileSync(path.join(DOCS_DIR, filename), 'utf-8');
    return {
      name: filename.replace(/\.md$/, ''),
      filename,
      content,
      words: content.trim().split(/\s+/).filter(Boolean).length,
    };
  });
}

function retrieveTopLexical(query: string, size = 100, overlap = 20, topK = 3) {
  const docs = loadPolicyDocs();
  const allChunks: Array<{ id: string; source: string; text: string; score: number }> = [];
  const docFreq = new Map<string, number>();
  const rawChunks: Array<{ id: string; source: string; text: string; terms: Set<string> }> = [];

  for (const doc of docs) {
    const chunks = chunkWords(doc.content, size, overlap);
    chunks.forEach((text, idx) => {
      const terms = new Set(tokenize(text));
      for (const t of terms) {
        docFreq.set(t, (docFreq.get(t) || 0) + 1);
      }
      rawChunks.push({ id: `${doc.name}-${idx}`, source: doc.name, text, terms });
    });
  }

  const total = Math.max(rawChunks.length, 1);
  const idf = new Map<string, number>();
  for (const [term, df] of docFreq.entries()) {
    idf.set(term, Math.log(1 + (total - df + 0.5) / (df + 0.5)));
  }

  for (const ch of rawChunks) {
    const score = lexicalScore(query, ch.text, idf);
    allChunks.push({ id: ch.id, source: ch.source, text: ch.text, score });
  }

  allChunks.sort((a, b) => b.score - a.score);
  return allChunks.slice(0, topK);
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('rate limit');
}

function getHttpErrorStatus(err: unknown): number {
  if (isRateLimitError(err)) return 429;
  return 500;
}

type GeminiRetryCallback = (info: {
  reason: 'rate_limit' | 'transient';
  waitMs: number;
  attempt: number;
  maxRetries: number;
}) => void;

function parseRetryDelayMs(msg: string): number | null {
  const secMatch = msg.match(/retry\s*(?:in|after)\s*(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    return Math.min(Math.ceil(Number(secMatch[1]) * 1000) + 500, 65_000);
  }
  const jsonMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (jsonMatch) {
    return Math.min(Number(jsonMatch[1]) * 1000 + 500, 65_000);
  }
  return null;
}

async function withGeminiRetry<T>(
  fn: () => Promise<T>,
  opts?: number | { maxRetries?: number; onRetry?: GeminiRetryCallback }
): Promise<T> {
  const maxRetries = typeof opts === 'number' ? opts : opts?.maxRetries ?? 5;
  const onRetry = typeof opts === 'object' ? opts?.onRetry : undefined;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const rateLimited = isRateLimitError(err);
      const isTransient =
        rateLimited ||
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('timed out');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }

      const parsedWait = rateLimited ? parseRetryDelayMs(msg) : null;
      const waitMs =
        parsedWait ??
        (rateLimited
          ? Math.min(4000 * 2 ** attempt, 35_000)
          : 800 * 2 ** attempt);

      onRetry?.({
        reason: rateLimited ? 'rate_limit' : 'transient',
        waitMs,
        attempt: attempt + 1,
        maxRetries,
      });

      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

function normalizeCategory(raw: string): Category {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  return (CATEGORIES as readonly string[]).includes(cleaned)
    ? (cleaned as Category)
    : 'other';
}

const FAST_MODEL = 'gemini-3.5-flash-lite';
const PRIMARY_MODEL = 'gemini-4-hydrogen';

async function runTextInteraction(
  input: string,
  opts?: {
    preferPrimary?: boolean;
    onRetry?: GeminiRetryCallback;
    maxRetries?: number;
    responseFormat?: {
      type: 'text';
      mime_type: 'application/json';
      schema: Record<string, unknown>;
    };
  }
) {
  const ai = getGeminiClient();
  const attemptModel = async (model: string, timeoutMs: number) => {
    const thinking_level = model === FAST_MODEL ? 'minimal' : 'low';
    return await Promise.race([
      ai.interactions.create({
        model,
        input,
        generation_config: { thinking_level },
        store: false,
        ...(opts?.responseFormat ? { response_format: opts.responseFormat } : {}),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`${model} timed out after ${timeoutMs}ms`)), timeoutMs)
      ),
    ]);
  };

  if (opts?.preferPrimary) {
    try {
      return await attemptModel(PRIMARY_MODEL, 10_000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const canFallback =
        msg.includes('503') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('timed out') ||
        msg.includes('UNAVAILABLE');
      if (!canFallback) throw err;
      return await withGeminiRetry(() => attemptModel(FAST_MODEL, 15_000), {
        maxRetries: opts?.maxRetries ?? 5,
        onRetry: opts?.onRetry,
      });
    }
  }

  return await withGeminiRetry(() => attemptModel(FAST_MODEL, 15_000), {
    maxRetries: opts?.maxRetries ?? 5,
    onRetry: opts?.onRetry,
  });
}

async function classifyTicket(
  text: string,
  customSystemPrompt?: string,
  onRetry?: GeminiRetryCallback
): Promise<Category> {
  const prompt = customSystemPrompt
    ? `${customSystemPrompt}\nTicket: ${text}\nAnswer with the single word only.`
    : `Classify this IT support ticket into exactly one word from: ${CATEGORIES.join(', ')}.\nTicket: ${text}\nAnswer with the single word only.`;

  const interaction = await runTextInteraction(prompt, { onRetry });
  return normalizeCategory(interaction.output_text || '');
}

async function classifyTicketsBatch(
  cases: Array<{ id: string; ticket: string }>,
  customSystemPrompt?: string
): Promise<Map<string, Category>> {
  const instruction = customSystemPrompt
    ? `${customSystemPrompt} Classify each IT support ticket independently into one of: ${CATEGORIES.join(', ')}.`
    : `Classify each IT support ticket independently into exactly one category from: ${CATEGORIES.join(', ')}.`;

  const serialized = JSON.stringify(
    cases.map((c) => ({ id: c.id, ticket: c.ticket }))
  );

  const interaction = await runTextInteraction(
    `${instruction}\n\nTickets:\n${serialized}`,
    {
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'The exact ticket case id.' },
              category: {
                type: 'string',
                description: 'Must be one of: access, network, hardware, other.',
              },
            },
            required: ['id', 'category'],
          },
        },
      },
    }
  );

  const parsed = JSON.parse((interaction.output_text || '[]').trim()) as Array<{
    id: string;
    category: string;
  }>;
  const map = new Map<string, Category>();
  for (const item of parsed) {
    if (item && typeof item.id === 'string') {
      map.set(item.id, normalizeCategory(String(item.category || '')));
    }
  }
  return map;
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
  baseDelaySec = 0.25,
  fetcher: typeof fetch = fetch
): Promise<{ result: Record<string, unknown>; logs: ServiceAttemptLog[] }> {
  let lastError = 'unknown error';
  const logs: ServiceAttemptLog[] = [];

  for (let i = 0; i < attempts; i++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetcher(url, {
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
          return { result: { error: `client error ${res.status}` }, logs };
        }
        const data = await res.json().catch(() => ({ ok: true }));
        logs.push({
          attempt: i + 1,
          statusCode: res.status,
          outcome: 'success',
          delayMs: 0,
          message: `HTTP ${res.status} OK`,
        });
        return { result: { ok: true, data }, logs };
      }
      lastError = `server error ${res.status}`;
      const waitMs = Math.round(baseDelaySec * 1000 * 2 ** i);
      logs.push({
        attempt: i + 1,
        statusCode: res.status,
        outcome: 'server_error',
        delayMs: i < attempts - 1 ? waitMs : 0,
        message: `HTTP ${res.status} — retrying with ${waitMs}ms backoff`,
      });
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      const waitMs = Math.round(baseDelaySec * 1000 * 2 ** i);
      logs.push({
        attempt: i + 1,
        outcome: 'network_error',
        delayMs: i < attempts - 1 ? waitMs : 0,
        message: `${lastError} — retrying with ${waitMs}ms backoff`,
      });
    }

    if (i < attempts - 1) {
      const waitMs = Math.round(baseDelaySec * 1000 * 2 ** i);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  return {
    result: { error: `failed after ${attempts} attempts: ${lastError}` },
    logs,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Ensure DB exists at startup
  const bootDb = ensureDatabase();
  bootDb.close();

  // Simulated target endpoint state for deterministic MCP retry demos
  const flakyCounters = new Map<string, number>();

  app.get('/api/test-target/:mode', (req, res) => {
    const { mode } = req.params;
    const auth = req.headers.authorization || '';
    if (mode === 'ok') {
      if (!auth.startsWith('Bearer ') || auth === 'Bearer ') {
        return res.status(401).json({ error: 'Missing bearer token' });
      }
      return res.json({
        authenticated: true,
        token: auth.replace('Bearer ', ''),
        service: 'helpdesk-status-api',
      });
    }
    if (mode === 'flaky_500') {
      const key = String(req.query.runId || 'default');
      const count = (flakyCounters.get(key) || 0) + 1;
      flakyCounters.set(key, count);
      if (count === 1) {
        return res.status(503).json({ error: 'Upstream transient 503' });
      }
      return res.json({
        authenticated: true,
        recoveredOnAttempt: count,
        service: 'helpdesk-status-api',
      });
    }
    if (mode === 'client_404') {
      return res.status(404).json({ error: 'Resource not found' });
    }
    if (mode === 'always_500') {
      return res.status(500).json({ error: 'Persistent 500 internal error' });
    }
    return res.status(400).json({ error: 'Unknown test mode' });
  });

  // Tickets & SQLite CRUD
  app.get('/api/tickets', (_req, res) => {
    const db = ensureDatabase();
    try {
      const rows = db
        .prepare('SELECT id, title, status, assignee FROM tickets ORDER BY id ASC')
        .all();
      res.json({ tickets: rows });
    } finally {
      db.close();
    }
  });

  app.post('/api/tickets', (req, res) => {
    const { title, status = 'open', assignee = 'asha' } = req.body || {};
    if (!title || typeof title !== 'string') {
      return res.status(400).json({ error: 'title is required' });
    }
    const db = ensureDatabase();
    try {
      const info = db
        .prepare('INSERT INTO tickets (title, status, assignee) VALUES (?, ?, ?)')
        .run(title.trim(), status, assignee);
      const row = db
        .prepare('SELECT id, title, status, assignee FROM tickets WHERE id = ?')
        .get(info.lastInsertRowid);
      res.status(201).json({ ticket: row });
    } finally {
      db.close();
    }
  });

  app.post('/api/tickets/reseed', (_req, res) => {
    const db = ensureDatabase();
    try {
      seedDatabase(db);
      const rows = db
        .prepare('SELECT id, title, status, assignee FROM tickets ORDER BY id ASC')
        .all();
      res.json({ tickets: rows });
    } finally {
      db.close();
    }
  });

  interface McpToolCallLog {
    id: string;
    timestamp: string;
    source: 'agent' | 'mcp_ui' | 'health_check';
    toolName: string;
    arguments: Record<string, unknown>;
    result: Record<string, unknown>;
    attempts: number;
    durationMs: number;
    ok: boolean;
  }

  const mcpToolCallLogs: McpToolCallLog[] = [];
  let mcpClientPromise: Promise<Client> | null = null;
  let activeMcpClient: Client | null = null;

  async function getMcpClient(): Promise<Client> {
    if (activeMcpClient) return activeMcpClient;
    if (mcpClientPromise) return mcpClientPromise;

    mcpClientPromise = (async () => {
      const client = new Client({
        name: 'helpdesk-agent-host',
        version: '1.0.0',
      });
      const tsxBin = path.resolve('node_modules/.bin/tsx');
      const transport = new StdioClientTransport({
        command: tsxBin,
        args: [path.resolve('mcp-server.ts')],
        env: {
          ...process.env,
          TICKET_DB: DB_PATH,
          STATUS_URL: DEFAULT_STATUS_URL,
          STATUS_TOKEN: DEFAULT_STATUS_TOKEN,
        },
      });
      transport.onclose = () => {
        activeMcpClient = null;
        mcpClientPromise = null;
      };
      await client.connect(transport);
      activeMcpClient = client;
      return client;
    })();

    try {
      return await mcpClientPromise;
    } catch (err) {
      mcpClientPromise = null;
      activeMcpClient = null;
      throw err;
    }
  }

  async function invokeMcpTool(
    toolName: 'get_ticket' | 'check_service',
    args: Record<string, unknown>,
    source: 'agent' | 'mcp_ui' | 'health_check'
  ): Promise<Record<string, unknown>> {
    const start = Date.now();
    const client = await getMcpClient();
    const response = await client.callTool({
      name: toolName,
      arguments: args,
    });

    const contentList = Array.isArray(response.content) ? response.content : [];
    const textBlock = contentList.find(
      (item): item is { type: 'text'; text: string } =>
        Boolean(item) && item.type === 'text' && typeof item.text === 'string'
    );
    const parsed = textBlock
      ? (JSON.parse(textBlock.text) as Record<string, unknown>)
      : { error: 'Empty MCP tool response' };

    const attempts =
      typeof parsed.attempts === 'number' ? parsed.attempts : 1;
    const ok =
      !parsed.error &&
      !(
        parsed.result &&
        typeof parsed.result === 'object' &&
        'error' in (parsed.result as Record<string, unknown>)
      );

    mcpToolCallLogs.unshift({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      source,
      toolName,
      arguments: args,
      result: parsed,
      attempts,
      durationMs: Date.now() - start,
      ok,
    });
    if (mcpToolCallLogs.length > 100) {
      mcpToolCallLogs.length = 100;
    }

    return parsed;
  }

  // MCP Server discovery, logs, and tool endpoints (via official @modelcontextprotocol/sdk Client)
  app.get('/api/mcp/tools', async (_req, res) => {
    try {
      const client = await getMcpClient();
      const listed = await client.listTools();
      res.json({
        server: {
          name: 'helpdesk-tools',
          version: '1.0.0',
          transport: 'stdio',
          entrypoint: 'mcp-server.ts',
        },
        tools: listed.tools || [],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to list MCP tools',
      });
    }
  });

  app.get('/api/mcp/logs', (_req, res) => {
    res.json({ logs: mcpToolCallLogs });
  });

  app.post('/api/mcp/logs/clear', (_req, res) => {
    mcpToolCallLogs.length = 0;
    res.json({ logs: [] });
  });

  app.post('/api/mcp/get-ticket', async (req, res) => {
    const ticketId = Number(req.body?.ticket_id);
    if (!Number.isInteger(ticketId)) {
      return res.status(400).json({ error: 'ticket_id must be an integer' });
    }
    try {
      const parsed = await invokeMcpTool(
        'get_ticket',
        { ticket_id: ticketId },
        'mcp_ui'
      );
      const { attempts: _attempts, ...clean } = parsed;
      res.json(clean);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MCP get_ticket call failed',
      });
    }
  });

  app.post('/api/mcp/check-service', async (req, res) => {
    const {
      mode = 'flaky_500',
      customUrl,
      token = DEFAULT_STATUS_TOKEN,
      attempts = 3,
      baseDelay = 0.25,
    } = req.body || {};

    let targetUrl = customUrl;
    if (!targetUrl) {
      if (mode === 'custom') {
        targetUrl = DEFAULT_STATUS_URL;
      } else {
        const runId =
          Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        targetUrl = `http://127.0.0.1:${PORT}/api/test-target/${encodeURIComponent(mode)}?runId=${runId}`;
      }
    }

    try {
      const parsed = await invokeMcpTool(
        'check_service',
        {
          url: targetUrl,
          token,
          attempts: Math.min(Math.max(Number(attempts) || 3, 1), 5),
          baseDelay: Math.min(Math.max(Number(baseDelay) || 0.25, 0.05), 1.5),
        },
        'mcp_ui'
      );
      res.json(parsed);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MCP check_service call failed',
      });
    }
  });

  interface RetrievedChunk {
    id: string;
    source: string;
    text: string;
    score: number;
  }

  const TriageStateAnnotation = Annotation.Root({
    ticket: Annotation<string>(),
    category: Annotation<Category>(),
    ticketRecord: Annotation<Record<string, unknown> | null>(),
    retrievedChunks: Annotation<RetrievedChunk[]>(),
    reply: Annotation<string>(),
  });

  type TriageStateType = typeof TriageStateAnnotation.State;

  const buildLangGraphTriageAgent = () => {
    const mcpLookupNode = async (state: TriageStateType) => {
      const idMatch = state.ticket.match(/(?:ticket\s*#?|#)(\d+)\b/i);
      const wantsServiceStatus =
        /\b(status|service\s*check|httpbin|outage|health)\b/i.test(state.ticket);

      let ticketRecord: Record<string, unknown> | null = null;
      if (idMatch) {
        const mcpTicket = await invokeMcpTool(
          'get_ticket',
          { ticket_id: Number(idMatch[1]) },
          'agent'
        );
        const { attempts: _attempts, ...cleanTicket } = mcpTicket;
        ticketRecord = cleanTicket;
      }

      if (wantsServiceStatus) {
        const mcpService = await invokeMcpTool(
          'check_service',
          { url: DEFAULT_STATUS_URL, token: DEFAULT_STATUS_TOKEN, attempts: 3, baseDelay: 0.25 },
          'agent'
        );
        ticketRecord = ticketRecord
          ? { ...ticketRecord, serviceStatus: mcpService.result }
          : { serviceStatus: mcpService.result };
      }

      return { ticketRecord };
    };

    const retrieveNode = async (
      state: TriageStateType,
      config?: RunnableConfig
    ) => {
      const cfg = (config?.configurable ?? {}) as {
        chunkSize?: number;
        overlap?: number;
      };
      const safeSize = Math.min(Math.max(Number(cfg.chunkSize) || 100, 40), 500);
      const safeOverlap = Math.min(
        Math.max(Number(cfg.overlap) || 20, 0),
        safeSize - 10
      );
      const retrievedChunks = retrieveTopLexical(
        state.ticket,
        safeSize,
        safeOverlap,
        3
      );
      return { retrievedChunks };
    };

    const classifyNode = async (
      state: TriageStateType,
      config?: RunnableConfig
    ) => {
      const cfg = (config?.configurable ?? {}) as {
        customPrompt?: string;
        onRetry?: GeminiRetryCallback;
      };
      const category = await classifyTicket(
        state.ticket,
        cfg.customPrompt,
        cfg.onRetry
      );
      return { category };
    };

    const makeHandler = (guidance: string) => {
      return async (state: TriageStateType, config?: RunnableConfig) => {
        const cfg = (config?.configurable ?? {}) as {
          classifyOnly?: boolean;
          onRetry?: GeminiRetryCallback;
        };
        if (cfg.classifyOnly) {
          return { reply: `[routed:${state.category}]` };
        }

        const contextText =
          state.retrievedChunks.length > 0
            ? state.retrievedChunks
                .map((c) => `[${c.source}] ${c.text}`)
                .join('\n\n')
            : 'No matching policy excerpts found.';
        const recordText = state.ticketRecord
          ? `\nExisting ticket record from MCP get_ticket: ${JSON.stringify(state.ticketRecord)}`
          : '';

        const handlerPrompt = `You are an IT helpdesk assistant. ${guidance}\nPolicy context:\n${contextText}${recordText}\n\nTicket: ${state.ticket}\nReply in 3 short steps.`;
        const handlerInteraction = await runTextInteraction(handlerPrompt, {
          preferPrimary: true,
          onRetry: cfg.onRetry,
        });
        return { reply: (handlerInteraction.output_text || '').trim() };
      };
    };

    return new StateGraph(TriageStateAnnotation)
      .addNode('mcp_lookup', mcpLookupNode)
      .addNode('retrieve', retrieveNode)
      .addNode('classify', classifyNode)
      .addNode('access', makeHandler(HANDLER_GUIDANCE.access))
      .addNode('network', makeHandler(HANDLER_GUIDANCE.network))
      .addNode('hardware', makeHandler(HANDLER_GUIDANCE.hardware))
      .addNode('other', makeHandler(HANDLER_GUIDANCE.other))
      .addEdge(START, 'mcp_lookup')
      .addEdge('mcp_lookup', 'retrieve')
      .addEdge('retrieve', 'classify')
      .addConditionalEdges(
        'classify',
        (state: TriageStateType) => state.category,
        {
          access: 'access',
          network: 'network',
          hardware: 'hardware',
          other: 'other',
        }
      )
      .addEdge('access', END)
      .addEdge('network', END)
      .addEdge('hardware', END)
      .addEdge('other', END)
      .compile();
  };

  const compiledTriageGraph = buildLangGraphTriageAgent();

  // Real @langchain/langgraph StateGraph Triage Agent execution
  app.post('/api/agent/run', async (req, res) => {
    const { ticket, chunkSize = 100, overlap = 20 } = req.body || {};
    if (!ticket || typeof ticket !== 'string' || !ticket.trim()) {
      return res.status(400).json({ error: 'ticket text is required' });
    }

    try {
      const initialState: TriageStateType = {
        ticket: ticket.trim(),
        category: 'other',
        ticketRecord: null,
        retrievedChunks: [],
        reply: '',
      };

      const steps: Array<{
        step: number;
        node: string;
        durationMs: number;
        update: Record<string, unknown>;
        stateAfter: TriageStateType;
      }> = [];

      let finalState: TriageStateType = initialState;
      let pendingStep: {
        step: number;
        node: string;
        durationMs: number;
        update: Record<string, unknown>;
      } | null = null;
      let lastTimestamp = Date.now();

      const stream = await compiledTriageGraph.stream(initialState, {
        streamMode: ['updates', 'values'],
        configurable: { chunkSize, overlap },
      });

      for await (const chunk of stream) {
        const [mode, payload] = chunk as [string, unknown];
        if (mode === 'updates' && payload && typeof payload === 'object') {
          const updateObj = payload as Record<string, Record<string, unknown>>;
          const nodeName = Object.keys(updateObj)[0];
          if (nodeName) {
            const now = Date.now();
            pendingStep = {
              step: steps.length + 1,
              node: nodeName,
              durationMs: now - lastTimestamp,
              update: structuredClone(updateObj[nodeName] || {}),
            };
            lastTimestamp = now;
          }
        } else if (mode === 'values' && payload && typeof payload === 'object') {
          const snapshot = structuredClone(payload as TriageStateType);
          finalState = snapshot;
          if (pendingStep) {
            steps.push({
              ...pendingStep,
              stateAfter: snapshot,
            });
            pendingStep = null;
          }
        }
      }

      if (pendingStep) {
        steps.push({
          ...pendingStep,
          stateAfter: finalState,
        });
      }

      res.json({
        state: finalState,
        executionOrder: steps.map((s) => s.node),
        steps,
      });
    } catch (err) {
      const status = getHttpErrorStatus(err);
      const message = isRateLimitError(err)
        ? '429 Rate limit exceeded (Free Tier limit). Please wait ~60 seconds and retry, or upgrade your API key tier in Settings > Secrets.'
        : err instanceof Error
        ? err.message
        : 'Agent execution failed';
      res.status(status).json({ error: message });
    }
  });

  // RAG Docs, Benchmark Questions & Real 4-Way Experiments
  app.get('/api/rag/docs', (_req, res) => {
    res.json({ docs: loadPolicyDocs() });
  });

  app.get('/api/rag/questions', (_req, res) => {
    const docs = loadPolicyDocs();
    res.json({
      questions: EXPERIMENT_QUESTIONS,
      docNames: docs.map((d) => d.name),
    });
  });

  app.post('/api/rag/chunk-preview', (req, res) => {
    const { docName, size = 100, overlap = 20 } = req.body || {};
    const docs = loadPolicyDocs();
    const doc = docs.find((d) => d.name === docName) || docs[0];
    if (!doc) return res.status(404).json({ error: 'No documents found' });
    try {
      const chunks = chunkWords(doc.content, Number(size), Number(overlap));
      res.json({ docName: doc.name, totalWords: doc.words, chunks });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid chunk parameters',
      });
    }
  });

  async function embedTextsWithGemini(
    ai: GoogleGenAI,
    texts: string[],
    taskType: 'RETRIEVAL_QUERY' | 'RETRIEVAL_DOCUMENT'
  ): Promise<number[][]> {
    const vectors: number[][] = [];
    const batchSize = 50;
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      const res = await withGeminiRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-2',
          contents: batch.map((text) => ({ parts: [{ text }] })),
          config: { taskType },
        })
      );
      const batchVecs = (res.embeddings || []).map((e) => e.values || []);
      if (batchVecs.length !== batch.length) {
        throw new Error(
          `Expected ${batch.length} embeddings from gemini-embedding-2, received ${batchVecs.length}`
        );
      }
      vectors.push(...batchVecs);
    }
    return vectors;
  }

  app.post('/api/rag/experiments', async (req, res) => {
    const bodyQuestions = req.body?.questions;
    const rawQuestions: Array<{ question: string; expected: string }> =
      Array.isArray(bodyQuestions) && bodyQuestions.length > 0
        ? bodyQuestions
        : EXPERIMENT_QUESTIONS;

    const questions = rawQuestions
      .map((q) => ({
        question: typeof q?.question === 'string' ? q.question.trim() : '',
        expected: typeof q?.expected === 'string' ? q.expected.trim() : '',
      }))
      .filter((q) => q.question.length > 0 && q.expected.length > 0);

    if (questions.length === 0) {
      return res.status(400).json({
        error: 'At least one valid question with an expected source document is required.',
      });
    }

    const docs = loadPolicyDocs();
    const validDocNames = new Set(docs.map((d) => d.name));
    const invalidDoc = questions.find((q) => !validDocNames.has(q.expected));
    if (invalidDoc) {
      return res.status(400).json({
        error: `Unknown expected source document "${invalidDoc.expected}". Must be one of: ${Array.from(validDocNames).join(', ')}`,
      });
    }

    const sizes = [100, 300];
    const results: Array<{
      embedder: 'lexical_bm25' | 'gemini-embedding-2';
      chunkSize: number;
      overlap: number;
      totalChunks: number;
      hitAt3: number;
      hits: number;
      totalQuestions: number;
      durationMs: number;
      details: Array<{
        question: string;
        expected: string;
        retrieved: string[];
        scores: number[];
        hit: boolean;
      }>;
    }> = [];

    // 1. Lexical BM25 experiments (chunk sizes 100 and 300)
    for (const size of sizes) {
      const tStart = Date.now();
      const overlap = Math.floor(size / 5);
      const allChunksCount = docs.reduce(
        (acc, d) => acc + chunkWords(d.content, size, overlap).length,
        0
      );
      let hits = 0;
      const details: Array<{
        question: string;
        expected: string;
        retrieved: string[];
        scores: number[];
        hit: boolean;
      }> = [];
      for (const item of questions) {
        const top = retrieveTopLexical(item.question, size, overlap, 3);
        const retrieved = top.map((t) => t.source);
        const scores = top.map((t) => Number(t.score.toFixed(4)));
        const hit = retrieved.includes(item.expected);
        if (hit) hits++;
        details.push({
          question: item.question,
          expected: item.expected,
          retrieved,
          scores,
          hit,
        });
      }
      results.push({
        embedder: 'lexical_bm25',
        chunkSize: size,
        overlap,
        totalChunks: allChunksCount,
        hitAt3: Number((hits / questions.length).toFixed(4)),
        hits,
        totalQuestions: questions.length,
        durationMs: Date.now() - tStart,
        details,
      });
    }

    // 2. Gemini Embedding 2 experiments (chunk sizes 100 and 300)
    try {
      const ai = getGeminiClient();
      const qEmbedStart = Date.now();
      const qVecs = await embedTextsWithGemini(
        ai,
        questions.map((q) => q.question),
        'RETRIEVAL_QUERY'
      );
      const qEmbedMs = Date.now() - qEmbedStart;

      for (const size of sizes) {
        const tStart = Date.now();
        const overlap = Math.floor(size / 5);
        const chunkRecords: Array<{ source: string; text: string }> = [];
        for (const doc of docs) {
          const chunks = chunkWords(doc.content, size, overlap);
          for (const text of chunks) {
            chunkRecords.push({ source: doc.name, text });
          }
        }

        const cVecs = await embedTextsWithGemini(
          ai,
          chunkRecords.map((c) => c.text),
          'RETRIEVAL_DOCUMENT'
        );

        let hits = 0;
        const details: Array<{
          question: string;
          expected: string;
          retrieved: string[];
          scores: number[];
          hit: boolean;
        }> = [];

        questions.forEach((item, qIdx) => {
          const qVec = qVecs[qIdx] || [];
          const scored = chunkRecords.map((ch, cIdx) => ({
            source: ch.source,
            score: cosineSimilarity(qVec, cVecs[cIdx] || []),
          }));
          scored.sort((a, b) => b.score - a.score);
          const top3 = scored.slice(0, 3);
          const retrieved = top3.map((s) => s.source);
          const scores = top3.map((s) => Number(s.score.toFixed(4)));
          const hit = retrieved.includes(item.expected);
          if (hit) hits++;
          details.push({
            question: item.question,
            expected: item.expected,
            retrieved,
            scores,
            hit,
          });
        });

        results.push({
          embedder: 'gemini-embedding-2',
          chunkSize: size,
          overlap,
          totalChunks: chunkRecords.length,
          hitAt3: Number((hits / questions.length).toFixed(4)),
          hits,
          totalQuestions: questions.length,
          durationMs: Date.now() - tStart + Math.round(qEmbedMs / sizes.length),
          details,
        });
      }
    } catch (err) {
      const status = getHttpErrorStatus(err);
      return res.status(status).json({
        error: isRateLimitError(err)
          ? '429 Rate limit exceeded for gemini-embedding-2. Wait ~60 seconds and retry.'
          : err instanceof Error
          ? err.message
          : 'Gemini embedding experiment failed',
        partialResults: results,
      });
    }

    res.json({
      timestamp: new Date().toISOString(),
      questionsUsed: questions,
      docStats: docs.map((d) => ({
        name: d.name,
        filename: d.filename,
        words: d.words,
      })),
      results,
    });
  });

  // Golden Dataset & Eval Suite
  app.get('/api/eval/golden', (_req, res) => {
    const raw = fs.readFileSync(GOLDEN_PATH, 'utf-8');
    res.json({ cases: JSON.parse(raw) });
  });

  app.post('/api/eval/run', async (req, res) => {
    const { limit, customPrompt, stream: wantStream = false } = req.body || {};
    const allCases: Array<{ id: string; ticket: string; expected: Category }> =
      JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf-8'));
    const requested = Number(limit);
    const maxCases =
      Number.isFinite(requested) && requested > 0
        ? Math.min(requested, allCases.length)
        : allCases.length;
    const subset = allCases.slice(0, maxCases);

    const emitSse = (event: string, data: unknown) => {
      if (!wantStream) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (wantStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
    }

    const evalStart = Date.now();
    let totalRateLimitRetries = 0;
    let paceDelayMs = 200;

    try {
      const results: Array<{
        id: string;
        ticket: string;
        expected: Category;
        got: Category;
        pass: boolean;
        latencyMs: number;
        retries: number;
        executionOrder: string[];
      }> = [];

      for (let i = 0; i < subset.length; i++) {
        const c = subset[i];
        let caseRetries = 0;
        emitSse('case_start', {
          index: i + 1,
          total: subset.length,
          id: c.id,
          ticket: c.ticket,
        });

        const tStart = Date.now();
        const executionOrder: string[] = [];
        let got: Category = 'other';

        const onRetry: GeminiRetryCallback = (info) => {
          caseRetries++;
          if (info.reason === 'rate_limit') {
            totalRateLimitRetries++;
            paceDelayMs = Math.max(paceDelayMs, 1200);
          }
          emitSse('rate_limit_wait', {
            id: c.id,
            index: i + 1,
            total: subset.length,
            reason: info.reason,
            waitMs: info.waitMs,
            attempt: info.attempt,
            maxRetries: info.maxRetries,
          });
        };

        const graphStream = await compiledTriageGraph.stream(
          {
            ticket: c.ticket,
            category: 'other',
            ticketRecord: null,
            retrievedChunks: [],
            reply: '',
          },
          {
            streamMode: 'updates',
            configurable: {
              chunkSize: 100,
              overlap: 20,
              customPrompt: customPrompt || undefined,
              classifyOnly: true,
              onRetry,
            },
          }
        );

        for await (const update of graphStream) {
          if (update && typeof update === 'object') {
            const nodeName = Object.keys(update)[0];
            if (nodeName) {
              executionOrder.push(nodeName);
              const nodeOut = (update as Record<string, Record<string, unknown>>)[
                nodeName
              ];
              if (nodeName === 'classify' && nodeOut?.category) {
                got = nodeOut.category as Category;
              }
            }
          }
        }

        const caseResult = {
          id: c.id,
          ticket: c.ticket,
          expected: c.expected,
          got,
          pass: got === c.expected,
          latencyMs: Date.now() - tStart,
          retries: caseRetries,
          executionOrder,
        };
        results.push(caseResult);
        emitSse('case_done', {
          index: i + 1,
          total: subset.length,
          result: caseResult,
        });

        if (i < subset.length - 1) {
          await new Promise((r) => setTimeout(r, paceDelayMs));
        }
      }

      const failures = results.filter((r) => !r.pass);
      const passed = results.length - failures.length;
      const accuracy = passed / results.length;
      const report = {
        accuracy: Number(accuracy.toFixed(4)),
        passed,
        total: results.length,
        thresholdMet: accuracy >= 0.9,
        rateLimitRetries: totalRateLimitRetries,
        durationMs: Date.now() - evalStart,
        failures,
        results,
      };

      if (wantStream) {
        emitSse('complete', report);
        res.end();
      } else {
        res.json(report);
      }
    } catch (err) {
      const status = getHttpErrorStatus(err);
      const message = isRateLimitError(err)
        ? '429 Rate limit exceeded even after automatic retries. Wait ~60 seconds and click Re-run Evaluation.'
        : err instanceof Error
        ? err.message
        : 'Evaluation failed';
      if (wantStream) {
        emitSse('error', { status, error: message });
        res.end();
      } else {
        res.status(status).json({ error: message });
      }
    }
  });

  app.post('/api/eval/unit-tests', async (_req, res) => {
    const unitResults: Array<{ name: string; pass: boolean; detail: string }> = [];

    // 1. test_short_text_gives_one_chunk
    const shortOut = chunkWords('one two three', 10, 2);
    unitResults.push({
      name: 'test_short_text_gives_one_chunk',
      pass: shortOut.length === 1,
      detail: `Expected 1 chunk, got ${shortOut.length}`,
    });

    // 2. test_chunks_overlap
    const seq = Array.from({ length: 100 }, (_, i) => String(i)).join(' ');
    const overlapped = chunkWords(seq, 40, 10);
    const tail = overlapped[0].split(' ').slice(-10).join(' ');
    const head = overlapped[1].split(' ').slice(0, 10).join(' ');
    unitResults.push({
      name: 'test_chunks_overlap',
      pass: tail === head,
      detail: tail === head ? '10-word overlap matches exactly' : `Mismatch: ${tail} vs ${head}`,
    });

    // 3. test_service_status_retries_500_then_succeeds (monkeypatched fetcher)
    let calls500 = 0;
    const mock500Then200: typeof fetch = async () => {
      calls500++;
      if (calls500 === 1) {
        return new Response(JSON.stringify({ err: 'busy' }), { status: 500 });
      }
      return new Response(JSON.stringify({ authenticated: true }), { status: 200 });
    };
    const retryRes = await serviceStatus('https://mock.test/bearer', 'tok', 3, 0.01, mock500Then200);
    unitResults.push({
      name: 'test_service_status_retries_500_then_succeeds',
      pass: retryRes.result.ok === true && calls500 === 2,
      detail: `ok=${String(retryRes.result.ok)}, attempts=${calls500}`,
    });

    // 4. test_service_status_does_not_retry_404
    let calls404 = 0;
    const mock404: typeof fetch = async () => {
      calls404++;
      return new Response(JSON.stringify({ err: 'not found' }), { status: 404 });
    };
    const noRetryRes = await serviceStatus('https://mock.test/bearer', 'tok', 3, 0.01, mock404);
    unitResults.push({
      name: 'test_service_status_does_not_retry_404',
      pass: noRetryRes.result.error === 'client error 404' && calls404 === 1,
      detail: `error="${String(noRetryRes.result.error)}", attempts=${calls404}`,
    });

    res.json({
      allPassed: unitResults.every((r) => r.pass),
      tests: unitResults,
    });
  });

  // Repository & Decisions explorer + standalone Python ZIP export
  function collectStandalonePythonFiles(): Array<{ path: string; content: string }> {
    const docFiles = fs.existsSync(DOCS_DIR)
      ? fs
          .readdirSync(DOCS_DIR)
          .filter((f) => f.endsWith('.md'))
          .sort()
          .map((f) => `docs/${f}`)
      : [];

    const trackedPaths = [
      'README.md',
      'DECISIONS.md',
      'requirements.txt',
      'requirements-ci.txt',
      'pytest.ini',
      'src/__init__.py',
      'src/agent.py',
      'src/mcp_server/__init__.py',
      'src/mcp_server/server.py',
      'src/mcp_server/ticket_tools.py',
      'src/mcp_server/try_client.py',
      'src/rag/__init__.py',
      'src/rag/chunking.py',
      'src/rag/experiments.py',
      'data/seed_db.py',
      ...docFiles,
      'tests/golden/classify.json',
      'tests/test_agent_eval.py',
      'tests/test_chunking.py',
      '.github/workflows/eval.yml',
    ];

    const files = trackedPaths
      .filter((rel) => fs.existsSync(path.resolve(rel)))
      .map((rel) => ({
        path: rel,
        content: fs.readFileSync(path.resolve(rel), 'utf-8'),
      }));

    // Include standalone Python .env.example and .gitignore for GitHub export
    files.push(
      {
        path: '.env.example',
        content:
          'GOOGLE_API_KEY=your_google_api_key_here\nTICKET_DB=data/tickets.db\nSTATUS_URL=https://httpbin.org/bearer\nSTATUS_TOKEN=demo-token\n',
      },
      {
        path: '.gitignore',
        content:
          '.env\n.venv/\n__pycache__/\n*.pyc\n.pytest_cache/\ndata/*.db\n',
      }
    );

    return files;
  }

  app.get('/api/repo/files', (_req, res) => {
    res.json({ files: collectStandalonePythonFiles() });
  });

  app.get('/api/repo/download.zip', async (_req, res) => {
    try {
      const zip = new JSZip();
      for (const file of collectStandalonePythonFiles()) {
        zip.file(file.path, file.content);
      }
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="helpdesk-agent-python.zip"'
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Failed to generate project ZIP',
      });
    }
  });

  // Health check for SQLite DB, Gemini API, and Status API
  let cachedGeminiHealth: {
    checkedAt: number;
    ok: boolean;
    status: 'reachable' | 'rate_limited' | 'error';
    detail: string;
    latencyMs: number;
  } | null = null;

  app.get('/api/health', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';

    // 1. SQLite Database check
    const dbStart = Date.now();
    let database: { ok: boolean; detail: string; latencyMs: number };
    try {
      const db = ensureDatabase();
      try {
        const row = db.prepare('SELECT COUNT(*) as cnt FROM tickets').get() as {
          cnt: number;
        };
        database = {
          ok: true,
          detail: `${row.cnt} tickets in ${path.relative(process.cwd(), DB_PATH) || 'data/tickets.db'}`,
          latencyMs: Date.now() - dbStart,
        };
      } finally {
        db.close();
      }
    } catch (err) {
      database = {
        ok: false,
        detail: err instanceof Error ? err.message : 'SQLite check failed',
        latencyMs: Date.now() - dbStart,
      };
    }

    // 2. Gemini API check (cached 60s unless ?refresh=1)
    let gemini = cachedGeminiHealth;
    if (!gemini || forceRefresh || Date.now() - gemini.checkedAt > 60_000) {
      const gemStart = Date.now();
      try {
        await runTextInteraction('Reply with ok.');
        gemini = {
          checkedAt: Date.now(),
          ok: true,
          status: 'reachable',
          detail: `${FAST_MODEL} reachable`,
          latencyMs: Date.now() - gemStart,
        };
      } catch (err) {
        const rateLimited = isRateLimitError(err);
        gemini = {
          checkedAt: Date.now(),
          ok: false,
          status: rateLimited ? 'rate_limited' : 'error',
          detail: rateLimited
            ? 'Reachable, rate limit active (retry in ~60s)'
            : err instanceof Error
            ? err.message
            : 'Gemini unreachable',
          latencyMs: Date.now() - gemStart,
        };
      }
      cachedGeminiHealth = gemini;
    }

    // 3. Status API check via MCP check_service tool
    const statusStart = Date.now();
    let statusApi: { ok: boolean; detail: string; url: string; latencyMs: number };
    try {
      const mcpCheck = await invokeMcpTool(
        'check_service',
        { url: DEFAULT_STATUS_URL, token: DEFAULT_STATUS_TOKEN, attempts: 1 },
        'health_check'
      );
      const innerResult = (mcpCheck.result || {}) as Record<string, unknown>;
      const ok = innerResult.ok === true;
      const host = new URL(DEFAULT_STATUS_URL).host;
      statusApi = {
        ok,
        url: DEFAULT_STATUS_URL,
        detail: ok
          ? `HTTP 200 via MCP · ${host}`
          : String(innerResult.error || `Error from ${host}`),
        latencyMs: Date.now() - statusStart,
      };
    } catch (err) {
      statusApi = {
        ok: false,
        url: DEFAULT_STATUS_URL,
        detail: err instanceof Error ? err.message : 'Status API unreachable',
        latencyMs: Date.now() - statusStart,
      };
    }

    res.json({
      checkedAt: new Date().toISOString(),
      database,
      gemini,
      statusApi,
    });
  });

  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  const httpServer = http.createServer(app);

  // Vite middleware in dev, static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Helpdesk Agent server running at http://localhost:${PORT}`);
  });
}

startServer();
