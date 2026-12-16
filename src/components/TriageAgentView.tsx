import React, { useState } from 'react';
import { ArrowRight, Play, RotateCcw } from 'lucide-react';
import type { AgentRunResult, Category } from '../types';

const SAMPLE_TICKETS = [
  {
    label: 'Ticket #1 (Access)',
    text: 'Ticket #1: I cannot log in to my email after the password reset',
  },
  {
    label: 'Ticket #2 (Network)',
    text: 'Ticket #2: My VPN drops every 10 minutes while working from a hotel',
  },
  {
    label: 'Ticket #3 (Hardware)',
    text: 'Ticket #3: Laptop battery is swollen and pushing the trackpad up',
  },
  {
    label: 'Software Request (Other)',
    text: 'Ticket #5: Requesting a GitHub Copilot seat charged to ENG-402',
  },
];

const CATEGORIES: Category[] = ['access', 'network', 'hardware', 'other'];

interface TriageAgentViewProps {
  externalTicket?: string;
  onClearExternal?: () => void;
}

export const TriageAgentView: React.FC<TriageAgentViewProps> = ({
  externalTicket,
  onClearExternal,
}) => {
  const [ticket, setTicket] = useState(
    externalTicket || SAMPLE_TICKETS[0].text
  );
  const [chunkSize, setChunkSize] = useState<number>(100);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [selectedStep, setSelectedStep] = useState<number>(1);

  React.useEffect(() => {
    if (externalTicket) {
      setTicket(externalTicket);
      onClearExternal?.();
    }
  }, [externalTicket, onClearExternal]);

  const runAgent = async (inputTicket?: string) => {
    const payload = (inputTicket ?? ticket).trim();
    if (!payload) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticket: payload,
          chunkSize,
          overlap: Math.floor(chunkSize / 5),
        }),
      });
      const data: AgentRunResult = await res.json();
      if (!res.ok) {
        throw new Error((data as unknown as { error?: string }).error || 'Failed to run triage agent');
      }
      setResult(data);
      setSelectedStep(data.steps?.[0]?.step ?? 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected error');
    } finally {
      setLoading(false);
    }
  };

  const activeCategory = result?.state.category;
  const activeStepObj =
    result?.steps.find((s) => s.step === selectedStep) ?? result?.steps[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          LangGraph Triage Agent
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Executes the four-stage state machine: classify ticket category, look up any referenced ID in SQLite via MCP, retrieve top policy chunks, and route to the specialized handler.
        </p>
      </div>

      {/* Input & Graph Controls */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-slate-700">
            Incoming Support Ticket
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {SAMPLE_TICKETS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => setTicket(sample.text)}
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <textarea
          value={ticket}
          onChange={(e) => setTicket(e.target.value)}
          rows={3}
          placeholder="Describe an IT issue or reference Ticket #1, #2, #3..."
          className="w-full rounded-md border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
        />

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span>RAG Chunk Size</span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {[100, 300].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setChunkSize(size)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 font-mono tabular-nums ${
                    chunkSize === size
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {size}w / {size / 5}w
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {result && (
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              disabled={loading || !ticket.trim()}
              onClick={() => runAgent()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {loading ? 'Running Graph...' : 'Run Triage Agent'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}
      </div>

      {/* StateGraph Execution Topology */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900">
              LangGraph StateGraph Execution Path
            </h2>
            {result && (
              <p className="text-xs text-slate-500 font-mono">
                Order: START → {result.executionOrder.join(' → ')} → END
              </p>
            )}
          </div>
          {result && (
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Total{' '}
              {result.steps.reduce((acc, n) => acc + n.durationMs, 0)} ms
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {['START', 'mcp_lookup', 'retrieve', 'classify'].map((nodeName, idx) => {
            const stepObj = result?.steps.find((s) => s.node === nodeName);
            const isActive =
              Boolean(stepObj) || (nodeName === 'START' && Boolean(result));
            return (
              <React.Fragment key={nodeName}>
                {idx > 0 && <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />}
                <div
                  className={`px-3 py-2 rounded-md border text-xs font-mono transition-colors ${
                    isActive
                      ? 'bg-blue-50 border-blue-200 text-blue-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="font-semibold">
                    {stepObj ? `${stepObj.step}. ${nodeName}` : nodeName}
                  </div>
                  {stepObj && (
                    <div className="text-[11px] text-blue-700 tabular-nums mt-0.5">
                      {stepObj.durationMs} ms
                    </div>
                  )}
                </div>
              </React.Fragment>
            );
          })}

          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />

          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((cat) => {
              const stepObj = result?.steps.find((s) => s.node === cat);
              const selected = Boolean(stepObj) || activeCategory === cat;
              return (
                <div
                  key={cat}
                  className={`px-3 py-2 rounded-md border text-xs font-mono transition-colors ${
                    selected
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  <div className="font-semibold">
                    {stepObj ? `${stepObj.step}. ${cat}` : cat}
                  </div>
                  {stepObj && (
                    <div className="text-[11px] text-slate-300 tabular-nums mt-0.5">
                      {stepObj.durationMs} ms
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
          <div
            className={`px-3 py-2 rounded-md border text-xs font-mono ${
              result
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold'
                : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            END
          </div>
        </div>
      </div>

      {/* Results Area */}
      {loading && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3 animate-pulse">
            <div className="h-4 w-40 bg-slate-200 rounded" />
            <div className="h-3 w-full bg-slate-100 rounded" />
            <div className="h-3 w-5/6 bg-slate-100 rounded" />
            <div className="h-3 w-4/6 bg-slate-100 rounded" />
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 animate-pulse">
            <div className="h-4 w-32 bg-slate-200 rounded" />
            <div className="h-16 w-full bg-slate-100 rounded" />
          </div>
        </div>
      )}

      {!loading && result && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Reply & Node Trace */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Handler Response
                </h2>
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <span>Category</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {result.state.category}
                  </span>
                </div>
              </div>
              <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                {result.state.reply}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Real Node Execution Order &amp; State Snapshots
                </h2>
                <span className="text-xs text-slate-500">
                  Click any node to inspect TriageState after execution
                </span>
              </div>

              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-4 font-medium w-16">Step</th>
                    <th className="py-2.5 px-4 font-medium w-32">Node</th>
                    <th className="py-2.5 px-4 font-medium">Fields Updated</th>
                    <th className="py-2.5 px-4 font-medium text-right w-24">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.steps.map((step) => {
                    const isSelected = activeStepObj?.step === step.step;
                    const updatedKeys = Object.keys(step.update).join(', ');
                    return (
                      <tr
                        key={`${step.step}-${step.node}`}
                        onClick={() => setSelectedStep(step.step)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">
                          {step.step}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {step.node}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-700">
                          {updatedKeys || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {step.durationMs} ms
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {activeStepObj && (
                <div className="border-t border-slate-200 bg-slate-950 text-slate-100 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-slate-300 font-semibold">
                      State after step {activeStepObj.step} ({activeStepObj.node})
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      Delta: {Object.keys(activeStepObj.update).join(', ')}
                    </span>
                  </div>
                  <pre className="text-[11px] font-mono overflow-x-auto max-h-72 leading-relaxed text-slate-100">
                    {JSON.stringify(activeStepObj.stateAfter, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: MCP Ticket Record + RAG Excerpts */}
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                MCP Ticket Record
              </h2>
              {result.state.ticketRecord ? (
                'error' in result.state.ticketRecord ? (
                  <p className="text-xs text-amber-700 font-mono">
                    {result.state.ticketRecord.error}
                  </p>
                ) : (
                  <dl className="grid grid-cols-2 gap-y-2 text-xs">
                    <dt className="text-slate-500">ID</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      #{result.state.ticketRecord.id}
                    </dd>
                    <dt className="text-slate-500">Status</dt>
                    <dd className="font-mono text-slate-900">
                      {result.state.ticketRecord.status}
                    </dd>
                    <dt className="text-slate-500">Assignee</dt>
                    <dd className="font-mono text-slate-900">
                      {result.state.ticketRecord.assignee}
                    </dd>
                    <dt className="text-slate-500 col-span-2 pt-1">Title</dt>
                    <dd className="text-slate-800 col-span-2">
                      {result.state.ticketRecord.title}
                    </dd>
                  </dl>
                )
              ) : (
                <p className="text-xs text-slate-500">
                  Include a ticket reference like <span className="font-mono text-slate-700">Ticket #1</span> to trigger <span className="font-mono text-slate-700">get_ticket</span>.
                </p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Retrieved Policy Excerpts
                </h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  Top {result.state.retrievedChunks.length}
                </span>
              </div>
              {result.state.retrievedChunks.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No matching chunks exceeded threshold.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {result.state.retrievedChunks.map((chunk) => (
                    <div key={chunk.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                        <span className="font-semibold text-slate-700">
                          {chunk.source}.md
                        </span>
                        <span className="tabular-nums">
                          score {chunk.score.toFixed(2)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed line-clamp-4">
                        {chunk.text}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {!loading && !result && (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800">
            Select a preset ticket or type your own above, then run the graph.
          </p>
          <p className="text-xs text-slate-500">
            The server invokes Gemini for classification and handler synthesis while querying SQLite and local Markdown policy chunks.
          </p>
        </div>
      )}
    </div>
  );
};
