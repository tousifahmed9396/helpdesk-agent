import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Play,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { Category, EvalCaseResult, GoldenCase, UnitTestResult } from '../types';

const FAILURE_NOTES_STORAGE_KEY = 'helpdesk_eval_failure_causes_v1';

interface EvalReport {
  accuracy: number;
  passed: number;
  total: number;
  thresholdMet: boolean;
  rateLimitRetries?: number;
  durationMs?: number;
  failures?: EvalCaseResult[];
  results: EvalCaseResult[];
}

export const EvalSuiteView: React.FC = () => {
  const [golden, setGolden] = useState<GoldenCase[]>([]);
  const [filterCat, setFilterCat] = useState<'all' | Category>('all');
  const [simulatePromptRegression, setSimulatePromptRegression] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [evalProgress, setEvalProgress] = useState<{
    completed: number;
    total: number;
    currentId?: string;
    rateLimitNotice?: string;
  } | null>(null);
  const [liveResults, setLiveResults] = useState<EvalCaseResult[]>([]);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalReport, setEvalReport] = useState<EvalReport | null>(null);

  const [failureCauses, setFailureCauses] = useState<Record<string, string>>(() => {
    try {
      const saved = localStorage.getItem(FAILURE_NOTES_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  const [unitTests, setUnitTests] = useState<UnitTestResult[]>([]);
  const [runningUnits, setRunningUnits] = useState(false);

  useEffect(() => {
    fetch('/api/eval/golden')
      .then((r) => r.json())
      .then((d) => {
        setGolden(d.cases || []);
      });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        FAILURE_NOTES_STORAGE_KEY,
        JSON.stringify(failureCauses)
      );
    } catch {
      // Ignore storage errors
    }
  }, [failureCauses]);

  const updateFailureCause = (id: string, value: string) => {
    setFailureCauses((prev) => ({ ...prev, [id]: value }));
  };

  const runGoldenEval = async () => {
    const totalCases = golden.length || 25;
    setRunningEval(true);
    setEvalError(null);
    setEvalReport(null);
    setLiveResults([]);
    setEvalProgress({ completed: 0, total: totalCases });

    try {
      const customPrompt = simulatePromptRegression
        ? 'Classify this ticket into one word from: access, network, hardware, other. Always prefer hardware if unsure.'
        : undefined;

      const res = await fetch('/api/eval/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          limit: totalCases,
          customPrompt,
          stream: true,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Evaluation failed');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          if (!frame.trim()) continue;
          let eventName = 'message';
          let dataStr = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataStr += line.slice(5).trim();
            }
          }
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr);

          if (eventName === 'case_start') {
            setEvalProgress((prev) => ({
              completed: prev?.completed ?? 0,
              total: payload.total ?? totalCases,
              currentId: payload.id,
              rateLimitNotice: undefined,
            }));
          } else if (eventName === 'rate_limit_wait') {
            const waitSec = (Number(payload.waitMs || 0) / 1000).toFixed(1);
            setEvalProgress((prev) => ({
              completed: prev?.completed ?? 0,
              total: payload.total ?? totalCases,
              currentId: payload.id,
              rateLimitNotice: `Free-tier rate limit reached on ${payload.id} — backing off ${waitSec}s (retry ${payload.attempt}/${payload.maxRetries}) so it is not marked as a false failure.`,
            }));
          } else if (eventName === 'case_done') {
            const caseResult = payload.result as EvalCaseResult;
            setLiveResults((prev) => [...prev, caseResult]);
            setEvalProgress({
              completed: payload.index,
              total: payload.total,
              currentId: caseResult.id,
              rateLimitNotice: undefined,
            });
          } else if (eventName === 'complete') {
            setEvalReport(payload as EvalReport);
          } else if (eventName === 'error') {
            throw new Error(payload.error || 'Evaluation failed');
          }
        }
      }
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Evaluation failed');
    } finally {
      setRunningEval(false);
    }
  };

  const runUnitTests = async () => {
    setRunningUnits(true);
    try {
      const res = await fetch('/api/eval/unit-tests', { method: 'POST' });
      const data = await res.json();
      setUnitTests(data.tests || []);
    } finally {
      setRunningUnits(false);
    }
  };

  const filteredCases =
    filterCat === 'all'
      ? golden
      : golden.filter((c) => c.expected === filterCat);

  const displayedResults = evalReport?.results || liveResults;
  const resultMap = new Map(displayedResults.map((r) => [r.id, r]));
  const totalCount = golden.length || 25;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Golden Dataset &amp; CI Evaluation Suite
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Executes the real LangGraph triage agent across all {totalCount} golden classification cases with automatic rate-limit backoff, tracks accuracy against the 90% threshold, and lets you diagnose failures by cause (agent, tool, or data).
        </p>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Real Agent Classification Eval ({totalCount} Cases)
              </h2>
              <p className="text-xs text-slate-500">
                Runs LangGraph StateGraph per case · assert accuracy &gt;= 0.90
              </p>
            </div>
            {evalReport && (
              <div className="text-right font-mono tabular-nums">
                <div
                  className={`text-lg font-semibold ${
                    evalReport.thresholdMet ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {(evalReport.accuracy * 100).toFixed(1)}%
                </div>
                <div className="text-[11px] text-slate-500">
                  {evalReport.passed}/{evalReport.total} passed
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={simulatePromptRegression}
                onChange={(e) => setSimulatePromptRegression(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              <span>Simulate biased prompt regression</span>
            </label>

            <button
              type="button"
              disabled={runningEval}
              onClick={runGoldenEval}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              {evalReport ? (
                <RotateCcw className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              {runningEval
                ? `Running ${evalProgress?.completed ?? 0}/${evalProgress?.total ?? totalCount}...`
                : evalReport
                ? `Re-run All ${totalCount} Cases`
                : `Run All ${totalCount} Cases`}
            </button>
          </div>

          {runningEval && evalProgress && (
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-600 font-mono tabular-nums">
                <span>
                  {evalProgress.currentId
                    ? `Evaluating ${evalProgress.currentId}...`
                    : 'Starting agent graph...'}
                </span>
                <span>
                  {evalProgress.completed}/{evalProgress.total}
                </span>
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-200"
                  style={{
                    width: `${Math.round(
                      (evalProgress.completed / Math.max(evalProgress.total, 1)) * 100
                    )}%`,
                  }}
                />
              </div>
              {evalProgress.rateLimitNotice && (
                <div className="flex items-start gap-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{evalProgress.rateLimitNotice}</span>
                </div>
              )}
            </div>
          )}

          {simulatePromptRegression && (
            <div className="flex items-start gap-2 p-2.5 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Regression mode active: injects a biased fallback instruction (&ldquo;prefer hardware if unsure&rdquo;) to produce Agent/Prompt failures for root-cause triage.
              </span>
            </div>
          )}

          {evalError && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
              {evalError}
            </div>
          )}
        </div>

        {/* Unit Tests */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Deterministic Tool &amp; Chunk Unit Tests
              </h2>
              <p className="text-xs text-slate-500">
                tests/test_chunking.py · chunk_words + service_status monkeypatch
              </p>
            </div>
            <button
              type="button"
              disabled={runningUnits}
              onClick={runUnitTests}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {runningUnits ? 'Running...' : 'Run Unit Tests'}
            </button>
          </div>

          {unitTests.length === 0 ? (
            <p className="text-xs text-slate-500 pt-2">
              Click Run Unit Tests to verify sliding-window chunk overlap, 500-to-200 retry recovery, and 404 fast-fail assertions.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {unitTests.map((t) => (
                <div
                  key={t.name}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-slate-900 truncate">
                      {t.name}
                    </div>
                    <div className="text-slate-500 text-[11px]">{t.detail}</div>
                  </div>
                  {t.pass ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-mono font-semibold shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      PASS
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-red-700 font-mono font-semibold shrink-0">
                      <XCircle className="w-3.5 h-3.5" />
                      FAIL
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Evaluation Summary & Failures List with Root-Cause Triage */}
      {evalReport && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Evaluation Results &amp; Failure Triage
              </h2>
              <p className="text-xs text-slate-600 font-mono tabular-nums">
                Accuracy: {(evalReport.accuracy * 100).toFixed(1)}% ·{' '}
                {evalReport.passed}/{evalReport.total} passed · Threshold 90.0%
                {typeof evalReport.rateLimitRetries === 'number' &&
                  ` · Rate-limit retries: ${evalReport.rateLimitRetries}`}
                {typeof evalReport.durationMs === 'number' &&
                  ` · ${(evalReport.durationMs / 1000).toFixed(1)}s`}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-mono font-semibold ${
                  evalReport.thresholdMet ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {evalReport.thresholdMet ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    THRESHOLD PASSED
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4" />
                    THRESHOLD FAILED
                  </>
                )}
              </span>
              <button
                type="button"
                disabled={runningEval}
                onClick={runGoldenEval}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Re-run
              </button>
            </div>
          </div>

          {(() => {
            const failures =
              evalReport.failures ?? evalReport.results.filter((r) => !r.pass);
            if (failures.length === 0) {
              return (
                <div className="px-5 py-4 text-xs text-emerald-700 font-medium">
                  0 failures — all {evalReport.total} cases matched their expected labels.
                </div>
              );
            }
            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-4 font-medium w-24">ID</th>
                      <th className="py-2.5 px-4 font-medium">Ticket Text</th>
                      <th className="py-2.5 px-4 font-medium w-24">Expected</th>
                      <th className="py-2.5 px-4 font-medium w-24">Predicted</th>
                      <th className="py-2.5 px-4 font-medium min-w-[280px]">
                        Failure Cause (agent / tool / data)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {failures.map((f) => (
                      <tr key={f.id} className="bg-red-50/30 align-top">
                        <td className="py-3 px-4 font-mono font-semibold text-red-800 whitespace-nowrap">
                          {f.id}
                        </td>
                        <td className="py-3 px-4 text-slate-800">{f.ticket}</td>
                        <td className="py-3 px-4 font-mono font-semibold text-emerald-700 whitespace-nowrap">
                          {f.expected}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold text-red-700 whitespace-nowrap">
                          {f.got}
                        </td>
                        <td className="py-2.5 px-4 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            {(['agent', 'tool', 'data'] as const).map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => updateFailureCause(f.id, tag)}
                                className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors ${
                                  (failureCauses[f.id] || '').trim().toLowerCase().startsWith(tag)
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {tag}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={failureCauses[f.id] || ''}
                            onChange={(e) =>
                              updateFailureCause(f.id, e.target.value)
                            }
                            placeholder="Write cause: agent, tool, or data (+ note)"
                            aria-label={`Failure cause for ${f.id}`}
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {/* Golden Dataset Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold text-slate-900">
            tests/golden/classify.json
            <span className="ml-2 text-xs font-normal text-slate-500 font-mono tabular-nums">
              {filteredCases.length} cases
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['all', 'access', 'network', 'hardware', 'other'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCat(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    filterCat === cat
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              )
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-500">
                <th className="py-2.5 px-4 font-medium w-28">Case ID</th>
                <th className="py-2.5 px-4 font-medium">Ticket Text</th>
                <th className="py-2.5 px-4 font-medium w-24">Expected</th>
                <th className="py-2.5 px-4 font-medium w-24">Predicted</th>
                <th className="py-2.5 px-4 font-medium w-44">Agent Path</th>
                <th className="py-2.5 px-4 font-medium text-right w-28">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCases.map((c) => {
                const res = resultMap.get(c.id);
                return (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-700">
                      {c.id}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800">{c.ticket}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-900">
                      {c.expected}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">
                      {res ? res.got : '—'}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">
                      {res?.executionOrder ? res.executionOrder.join(' → ') : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {res ? (
                        res.pass ? (
                          <span className="text-emerald-700 font-semibold">
                            PASS · {res.latencyMs}ms
                          </span>
                        ) : (
                          <span className="text-red-700 font-semibold">
                            FAIL · {res.latencyMs}ms
                          </span>
                        )
                      ) : (
                        <span className="text-slate-400">Pending</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
