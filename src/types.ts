export type Category = 'access' | 'network' | 'hardware' | 'other';

export interface TicketRow {
  id: number;
  title: string;
  status: string;
  assignee: string;
}

export interface RetrievedChunk {
  id: string;
  source: string;
  text: string;
  score: number;
}

export interface TriageState {
  ticket: string;
  category: Category;
  ticketRecord: TicketRow | { error: string } | null;
  retrievedChunks: RetrievedChunk[];
  reply: string;
}

export interface AgentNodeStep {
  step: number;
  node: string;
  durationMs: number;
  update: Record<string, unknown>;
  stateAfter: TriageState;
}

export interface AgentRunResult {
  state: TriageState;
  executionOrder: string[];
  steps: AgentNodeStep[];
}

export interface ServiceAttemptLog {
  attempt: number;
  statusCode?: number;
  outcome: 'success' | 'client_error' | 'server_error' | 'network_error';
  delayMs: number;
  message: string;
}

export interface PolicyDoc {
  name: string;
  filename: string;
  content: string;
  words: number;
}

export interface RagQuestion {
  question: string;
  expected: string;
}

export interface RagExperimentRow {
  embedder: string;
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
}

export interface RagExperimentResponse {
  timestamp: string;
  questionsUsed: RagQuestion[];
  docStats: Array<{ name: string; filename: string; words: number }>;
  results: RagExperimentRow[];
}

export interface GoldenCase {
  id: string;
  ticket: string;
  expected: Category;
}

export interface EvalCaseResult {
  id: string;
  ticket: string;
  expected: Category;
  got: Category;
  pass: boolean;
  latencyMs: number;
  retries?: number;
  executionOrder?: string[];
}

export interface UnitTestResult {
  name: string;
  pass: boolean;
  detail: string;
}

export interface RepoFile {
  path: string;
  content: string;
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpToolCallLog {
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

