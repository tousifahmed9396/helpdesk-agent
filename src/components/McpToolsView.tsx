import React, { useCallback, useEffect, useState } from 'react';
import { Database, Play, Plus, RefreshCw, Search, Server, Trash2 } from 'lucide-react';
import type {
  McpToolCallLog,
  McpToolDefinition,
  ServiceAttemptLog,
  TicketRow,
} from '../types';

interface McpToolsViewProps {
  onSendTicketToAgent: (ticketText: string) => void;
}

export const McpToolsView: React.FC<McpToolsViewProps> = ({
  onSendTicketToAgent,
}) => {
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(true);
  const [newTitle, setNewTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState('asha');

  // get_ticket caller
  const [lookupId, setLookupId] = useState('1');
  const [lookupResult, setLookupResult] = useState<unknown>(null);

  // check_service retry tester
  const [serviceMode, setServiceMode] = useState<
    'flaky_500' | 'client_404' | 'always_500' | 'ok' | 'custom'
  >('flaky_500');
  const [customUrl, setCustomUrl] = useState('https://httpbin.org/bearer');
  const [token, setToken] = useState('demo-token');
  const [attempts, setAttempts] = useState(3);
  const [baseDelay, setBaseDelay] = useState(0.25);
  const [checkingService, setCheckingService] = useState(false);
  const [serviceResult, setServiceResult] = useState<{
    url: string;
    result: Record<string, unknown>;
    logs: ServiceAttemptLog[];
  } | null>(null);

  const [mcpServerInfo, setMcpServerInfo] = useState<{
    name: string;
    version: string;
    transport: string;
    entrypoint: string;
  } | null>(null);
  const [mcpTools, setMcpTools] = useState<McpToolDefinition[]>([]);
  const [callLogs, setCallLogs] = useState<McpToolCallLog[]>([]);

  const fetchTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const res = await fetch('/api/tickets');
      const data = await res.json();
      setTickets(data.tickets || []);
    } finally {
      setLoadingTickets(false);
    }
  }, []);

  const fetchMcpMetadataAndLogs = useCallback(async () => {
    const [toolsRes, logsRes] = await Promise.all([
      fetch('/api/mcp/tools'),
      fetch('/api/mcp/logs'),
    ]);
    if (toolsRes.ok) {
      const toolsData = await toolsRes.json();
      setMcpServerInfo(toolsData.server || null);
      setMcpTools(toolsData.tools || []);
    }
    if (logsRes.ok) {
      const logsData = await logsRes.json();
      setCallLogs(logsData.logs || []);
    }
  }, []);

  useEffect(() => {
    fetchTickets();
    fetchMcpMetadataAndLogs();
  }, [fetchTickets, fetchMcpMetadataAndLogs]);

  const handleAddTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const res = await fetch('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: newTitle, status: 'open', assignee: newAssignee }),
    });
    if (res.ok) {
      setNewTitle('');
      fetchTickets();
    }
  };

  const handleReseed = async () => {
    const res = await fetch('/api/tickets/reseed', { method: 'POST' });
    const data = await res.json();
    setTickets(data.tickets || []);
  };

  const handleGetTicket = async () => {
    const res = await fetch('/api/mcp/get-ticket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket_id: Number(lookupId) }),
    });
    setLookupResult(await res.json());
    fetchMcpMetadataAndLogs();
  };

  const handleCheckService = async () => {
    setCheckingService(true);
    try {
      const res = await fetch('/api/mcp/check-service', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: serviceMode === 'custom' ? undefined : serviceMode,
          customUrl: serviceMode === 'custom' ? customUrl : undefined,
          token,
          attempts,
          baseDelay,
        }),
      });
      setServiceResult(await res.json());
      fetchMcpMetadataAndLogs();
    } finally {
      setCheckingService(false);
    }
  };

  const handleClearLogs = async () => {
    await fetch('/api/mcp/logs/clear', { method: 'POST' });
    setCallLogs([]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          MCP Tool Server & SQLite State
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Tools are served over a real <span className="font-mono text-slate-800">@modelcontextprotocol/sdk</span> stdio subprocess (<span className="font-mono text-slate-800">mcp-server.ts</span>) and invoked by both the LangGraph agent and UI testers via the MCP Client.
        </p>
      </div>

      {/* Reported MCP Server Tools */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              MCP Server Tools (listTools)
            </h2>
            {mcpServerInfo && (
              <span className="text-xs text-slate-500 font-mono">
                {mcpServerInfo.name} · {mcpServerInfo.transport} · {mcpServerInfo.entrypoint}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={fetchMcpMetadataAndLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Tools &amp; Logs
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {mcpTools.length === 0 ? (
            <div className="p-4 text-xs text-slate-500">
              Querying MCP server tool registry...
            </div>
          ) : (
            mcpTools.map((tool) => {
              const props =
                (tool.inputSchema?.properties as Record<string, { type?: string; description?: string }>) ||
                {};
              return (
                <div key={tool.name} className="p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-slate-900">
                      {tool.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      Params: {Object.keys(props).join(', ') || 'none'}
                    </span>
                  </div>
                  {tool.description && (
                    <p className="text-xs text-slate-600">{tool.description}</p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* SQLite Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              data/tickets.db
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {tickets.length} rows
            </span>
          </div>
          <button
            type="button"
            onClick={handleReseed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reseed Default Rows
          </button>
        </div>

        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
              <th className="py-2.5 px-4 font-medium w-16">ID</th>
              <th className="py-2.5 px-4 font-medium">Title</th>
              <th className="py-2.5 px-4 font-medium w-32">Status</th>
              <th className="py-2.5 px-4 font-medium w-28">Assignee</th>
              <th className="py-2.5 px-4 font-medium text-right w-32">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loadingTickets ? (
              <tr>
                <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                  Loading SQLite rows...
                </td>
              </tr>
            ) : (
              tickets.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-900">
                    {row.id}
                  </td>
                  <td className="py-2.5 px-4 text-slate-800">{row.title}</td>
                  <td className="py-2.5 px-4 font-mono">
                    <span
                      className={
                        row.status === 'open'
                          ? 'text-emerald-700 font-medium'
                          : row.status === 'in_progress'
                          ? 'text-amber-700 font-medium'
                          : 'text-slate-500'
                      }
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700">
                    {row.assignee}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        onSendTicketToAgent(`Ticket #${row.id}: ${row.title}`)
                      }
                      className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap"
                    >
                      Triage in Agent
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <form
          onSubmit={handleAddTicket}
          className="px-5 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center gap-3"
        >
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add new ticket title to SQLite..."
            className="flex-1 min-w-[220px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          <select
            value={newAssignee}
            onChange={(e) => setNewAssignee(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 font-mono"
          >
            <option value="asha">asha</option>
            <option value="ravi">ravi</option>
            <option value="meena">meena</option>
          </select>
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Insert Row
          </button>
        </form>
      </div>

      {/* Two Tool Testers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* get_ticket */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 font-mono">
              get_ticket(ticket_id: int)
            </h2>
            <p className="text-xs text-slate-600">
              Parameterized SQLite query returning a ticket row dict or explicit not-found error dict.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="number"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              className="w-28 rounded-md border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
              placeholder="ID"
            />
            <button
              type="button"
              onClick={handleGetTicket}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              Invoke Tool
            </button>
          </div>

          {lookupResult !== null && (
            <pre className="p-3 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto">
              {JSON.stringify(lookupResult, null, 2)}
            </pre>
          )}
        </div>

        {/* check_service */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-slate-900 font-mono">
              check_service() / service_status()
            </h2>
            <p className="text-xs text-slate-600">
              Sends Bearer auth header; retries 5xx and network errors with exponential backoff while failing fast on 4xx client errors.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="col-span-2">
              <label className="block text-slate-600 mb-1 font-medium">
                Target Scenario
              </label>
              <select
                value={serviceMode}
                onChange={(e) =>
                  setServiceMode(
                    e.target.value as
                      | 'flaky_500'
                      | 'client_404'
                      | 'always_500'
                      | 'ok'
                      | 'custom'
                  )
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                <option value="flaky_500">
                  Transient 503 then 200 OK (demonstrates retry recovery)
                </option>
                <option value="client_404">
                  404 Client Error (fails fast, 0 retries)
                </option>
                <option value="always_500">
                  Persistent 500 Server Error (exhausts all attempts)
                </option>
                <option value="ok">200 OK Bearer Authenticated</option>
                <option value="custom">Custom URL (e.g. https://httpbin.org/bearer)</option>
              </select>
            </div>

            {serviceMode === 'custom' && (
              <div className="col-span-2">
                <label className="block text-slate-600 mb-1 font-medium">
                  STATUS_URL
                </label>
                <input
                  type="text"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs font-mono text-slate-900"
                />
              </div>
            )}

            <div>
              <label className="block text-slate-600 mb-1 font-medium">
                STATUS_TOKEN
              </label>
              <input
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs font-mono text-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-600 mb-1 font-medium">
                  Attempts
                </label>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={attempts}
                  onChange={(e) => setAttempts(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1 font-medium">
                  Delay (s)
                </label>
                <input
                  type="number"
                  step={0.05}
                  min={0.05}
                  max={1.5}
                  value={baseDelay}
                  onChange={(e) => setBaseDelay(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={checkingService}
            onClick={handleCheckService}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {checkingService ? 'Calling Endpoint...' : 'Run check_service'}
          </button>

          {serviceResult && (
            <div className="space-y-3 pt-1">
              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3 font-medium">Attempt</th>
                      <th className="py-2 px-3 font-medium">Outcome</th>
                      <th className="py-2 px-3 font-medium text-right">Backoff</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {serviceResult.logs.map((log) => (
                      <tr key={log.attempt}>
                        <td className="py-2 px-3 font-mono tabular-nums font-semibold">
                          #{log.attempt}
                        </td>
                        <td className="py-2 px-3 text-slate-700">{log.message}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                          {log.delayMs > 0 ? `${log.delayMs} ms` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <pre className="p-3 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto">
                {JSON.stringify(serviceResult.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Real MCP Tool Call Log */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              MCP Tool Call Log
            </h2>
            <p className="text-xs text-slate-500">
              Every real <span className="font-mono">client.callTool(...)</span> invocation with arguments, result, and attempt count.
            </p>
          </div>
          {callLogs.length > 0 && (
            <button
              type="button"
              onClick={handleClearLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Log
            </button>
          )}
        </div>

        {callLogs.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No MCP tool calls recorded yet. Run the Triage Agent on a ticket with an ID (e.g. Ticket #1) or invoke a tool above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/40">
                  <th className="py-2.5 px-4 font-medium w-24">Time</th>
                  <th className="py-2.5 px-4 font-medium w-24">Caller</th>
                  <th className="py-2.5 px-4 font-medium w-32">Tool</th>
                  <th className="py-2.5 px-4 font-medium">Arguments</th>
                  <th className="py-2.5 px-4 font-medium">Result</th>
                  <th className="py-2.5 px-4 font-medium text-right w-28">Attempts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {callLogs.map((entry) => (
                  <tr key={entry.id} className="align-top hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {entry.source}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {entry.toolName}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-700 max-w-xs break-all">
                      {JSON.stringify(entry.arguments)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-800 max-w-md break-all">
                      {JSON.stringify(entry.result)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          entry.ok
                            ? 'text-emerald-700 font-semibold'
                            : 'text-red-700 font-semibold'
                        }
                      >
                        {entry.attempts} · {entry.durationMs}ms
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
