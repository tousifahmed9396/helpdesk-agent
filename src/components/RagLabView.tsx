import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  FlaskConical,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  PolicyDoc,
  RagExperimentResponse,
  RagExperimentRow,
  RagQuestion,
} from '../types';

const STORAGE_KEY = 'helpdesk_rag_questions_v1';

export const RagLabView: React.FC = () => {
  const [docs, setDocs] = useState<PolicyDoc[]>([]);
  const [docNames, setDocNames] = useState<string[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<string>('vpn_policy');
  const [chunkSize, setChunkSize] = useState<number>(100);
  const [overlap, setOverlap] = useState<number>(20);
  const [chunks, setChunks] = useState<string[]>([]);

  const [defaultQuestions, setDefaultQuestions] = useState<RagQuestion[]>([]);
  const [questions, setQuestions] = useState<RagQuestion[]>([]);

  const [runningExp, setRunningExp] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<RagExperimentResponse | null>(null);
  const [experiments, setExperiments] = useState<RagExperimentRow[]>([]);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch('/api/rag/docs').then((r) => r.json()),
      fetch('/api/rag/questions').then((r) => r.json()),
    ]).then(([docsData, qData]) => {
      const loadedDocs: PolicyDoc[] = docsData.docs || [];
      setDocs(loadedDocs);
      const names: string[] =
        qData.docNames || loadedDocs.map((d) => d.name);
      setDocNames(names);
      const defaults: RagQuestion[] = qData.questions || [];
      setDefaultQuestions(defaults);

      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setQuestions(parsed);
            return;
          }
        }
      } catch {
        // Ignore invalid localStorage state
      }
      setQuestions(defaults);
    });
  }, []);

  useEffect(() => {
    if (questions.length > 0) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(questions));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [questions]);

  useEffect(() => {
    if (!selectedDoc) return;
    fetch('/api/rag/chunk-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docName: selectedDoc, size: chunkSize, overlap }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.chunks) setChunks(d.chunks);
      });
  }, [selectedDoc, chunkSize, overlap]);

  const updateQuestionText = (idx: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, question: value } : q))
    );
  };

  const updateQuestionExpected = (idx: number, expected: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, expected } : q))
    );
  };

  const addQuestion = () => {
    setQuestions((prev) => [
      ...prev,
      {
        question: '',
        expected: docNames[0] || 'vpn_policy',
      },
    ]);
  };

  const removeQuestion = (idx: number) => {
    if (questions.length <= 1) return;
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const resetQuestions = () => {
    setQuestions(defaultQuestions);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const validQuestionsCount = questions.filter(
    (q) => q.question.trim().length > 0 && q.expected.trim().length > 0
  ).length;

  const runExperiments = async () => {
    const cleaned = questions
      .map((q) => ({
        question: q.question.trim(),
        expected: q.expected.trim(),
      }))
      .filter((q) => q.question.length > 0 && q.expected.length > 0);

    if (cleaned.length === 0) {
      setExpError('Enter at least one non-empty question mapped to a policy document.');
      return;
    }

    setRunningExp(true);
    setExpError(null);
    setExperiments([]);
    setLastRun(null);
    setExpandedRow(null);

    try {
      const res = await fetch('/api/rag/experiments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questions: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (Array.isArray(data.partialResults)) {
          setExperiments(data.partialResults);
        }
        throw new Error(data.error || 'Experiment failed');
      }
      setLastRun(data as RagExperimentResponse);
      setExperiments(data.results || []);
    } catch (err) {
      setExpError(err instanceof Error ? err.message : 'Experiment failed');
    } finally {
      setRunningExp(false);
    }
  };

  const handleExportJson = () => {
    if (experiments.length === 0) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      runTimestamp: lastRun?.timestamp || new Date().toISOString(),
      documents:
        lastRun?.docStats ||
        docs.map((d) => ({
          name: d.name,
          filename: d.filename,
          words: d.words,
        })),
      questions: lastRun?.questionsUsed || questions,
      summary: experiments.map((row) => ({
        embedder: row.embedder,
        chunkSize: row.chunkSize,
        overlap: row.overlap,
        totalChunks: row.totalChunks,
        hits: row.hits,
        totalQuestions: row.totalQuestions,
        hitAt3: row.hitAt3,
        durationMs: row.durationMs,
      })),
      results: experiments,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const stamp = (lastRun?.timestamp || new Date().toISOString())
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    link.href = url;
    link.download = `rag-hit3-experiment-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const activeDoc = docs.find((d) => d.name === selectedDoc);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          RAG Policy Ingestion &amp; Experiments
        </h1>
        <p className="text-sm text-slate-600 max-w-3xl">
          Run real Hit@3 retrieval benchmarks on the six IT policy Markdown documents comparing chunk sizes (100 vs 300 words) and retrieval methods (lexical BM25 vs <span className="font-mono text-slate-800">gemini-embedding-2</span>).
        </p>
      </div>

      {/* Editable Benchmark Questions */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Benchmark Questions ({validQuestionsCount} active)
            </h2>
            <p className="text-xs text-slate-500">
              Edit any question or change its expected source document before running the 4-way experiment.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetQuestions}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset 15 Defaults
            </button>
            <button
              type="button"
              onClick={addQuestion}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Question
            </button>
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
          {questions.map((item, idx) => (
            <div
              key={idx}
              className="px-4 py-2 flex flex-wrap sm:flex-nowrap items-center gap-2.5 hover:bg-slate-50/50"
            >
              <span className="w-6 text-xs font-mono tabular-nums text-slate-400 text-right shrink-0">
                {idx + 1}.
              </span>
              <input
                type="text"
                value={item.question}
                onChange={(e) => updateQuestionText(idx, e.target.value)}
                placeholder="Enter policy benchmark question..."
                className="flex-1 min-w-[220px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <select
                value={item.expected}
                onChange={(e) => updateQuestionExpected(idx, e.target.value)}
                className="w-44 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-800 focus:border-blue-600 focus:outline-none shrink-0"
                aria-label={`Expected source document for question ${idx + 1}`}
              >
                {docNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => removeQuestion(idx)}
                disabled={questions.length <= 1}
                title="Remove question"
                className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Hit@3 Experiment Runner & 4-Combination Table */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-slate-500" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Chunk Size &amp; Retrieval Hit@3 Comparison
              </h2>
              <p className="text-xs text-slate-500">
                Evaluates all 4 combinations: lexical BM25 vs <span className="font-mono">gemini-embedding-2</span> across 100w (overlap 20) and 300w (overlap 60) chunks on {validQuestionsCount} questions.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {experiments.length > 0 && (
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON
              </button>
            )}
            <button
              type="button"
              disabled={runningExp || validQuestionsCount === 0}
              onClick={runExperiments}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {runningExp
                ? `Running ${validQuestionsCount} Queries (4 Runs)...`
                : 'Run 4-Way Experiment'}
            </button>
          </div>
        </div>

        {expError && (
          <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
            {expError}
          </div>
        )}

        {experiments.length === 0 && !runningExp && !expError && (
          <div className="p-6 rounded-md border border-dashed border-slate-200 text-center text-xs text-slate-500">
            Click <span className="font-semibold text-slate-700">Run 4-Way Experiment</span> to compute real Hit@3 scores across lexical BM25 and Gemini embeddings on the six policy documents.
          </div>
        )}

        {experiments.length > 0 && (
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Retrieval Method</th>
                  <th className="py-2.5 px-4 font-medium text-right">Chunk Size</th>
                  <th className="py-2.5 px-4 font-medium text-right">Overlap</th>
                  <th className="py-2.5 px-4 font-medium text-right">Chunks</th>
                  <th className="py-2.5 px-4 font-medium text-right">Hits</th>
                  <th className="py-2.5 px-4 font-medium text-right">Hit@3</th>
                  <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                  <th className="py-2.5 px-4 font-medium text-right">Trace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {experiments.map((row) => {
                  const key = `${row.embedder}-${row.chunkSize}`;
                  const isExpanded = expandedRow === key;
                  return (
                    <React.Fragment key={key}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {row.embedder}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.chunkSize} words
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.overlap}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.totalChunks}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.hits} / {row.totalQuestions}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                          {row.hitAt3.toFixed(3)} ({Math.round(row.hitAt3 * 100)}%)
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                          {row.durationMs} ms
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRow(isExpanded ? null : key)
                            }
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            {isExpanded ? 'Hide' : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={8} className="bg-slate-50 p-4">
                            <div className="space-y-1.5 max-h-72 overflow-y-auto">
                              {row.details.map((d, i) => (
                                <div
                                  key={i}
                                  className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 border-b border-slate-200/70 last:border-0"
                                >
                                  <span className="text-slate-800">
                                    <span className="font-mono text-slate-400 mr-1.5">
                                      {i + 1}.
                                    </span>
                                    {d.question}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
                                    <span className="text-slate-500">
                                      exp: {d.expected}
                                    </span>
                                    <span className="text-slate-600">
                                      top3: [
                                      {d.retrieved
                                        .map((src, sIdx) =>
                                          d.scores && d.scores[sIdx] !== undefined
                                            ? `${src} (${d.scores[sIdx].toFixed(3)})`
                                            : src
                                        )
                                        .join(', ')}
                                      ]
                                    </span>
                                    <span
                                      className={
                                        d.hit
                                          ? 'text-emerald-700 font-semibold'
                                          : 'text-red-600 font-semibold'
                                      }
                                    >
                                      {d.hit ? 'HIT' : 'MISS'}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Policy Docs & Live Chunk Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Document List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              Policy Corpus (docs/)
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {docs.map((doc) => {
              const active = doc.name === selectedDoc;
              return (
                <button
                  key={doc.name}
                  type="button"
                  onClick={() => setSelectedDoc(doc.name)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between transition-colors ${
                    active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`text-xs font-mono ${
                      active ? 'font-semibold text-blue-900' : 'text-slate-800'
                    }`}
                  >
                    {doc.filename}
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    {doc.words}w
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Chunker Preview */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 font-mono">
                {activeDoc?.filename || 'Policy Document'}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {activeDoc?.words || 0} words · {chunks.length} chunks generated
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 text-slate-600">
                <span>Size</span>
                <input
                  type="number"
                  min={40}
                  max={400}
                  step={20}
                  value={chunkSize}
                  onChange={(e) => {
                    const next = Math.max(40, Number(e.target.value) || 100);
                    setChunkSize(next);
                    if (overlap >= next) setOverlap(Math.floor(next / 5));
                  }}
                  className="w-16 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums text-slate-900"
                />
              </label>
              <label className="flex items-center gap-1.5 text-slate-600">
                <span>Overlap</span>
                <input
                  type="number"
                  min={0}
                  max={chunkSize - 5}
                  step={5}
                  value={overlap}
                  onChange={(e) =>
                    setOverlap(
                      Math.min(
                        chunkSize - 5,
                        Math.max(0, Number(e.target.value) || 0)
                      )
                    )
                  }
                  className="w-16 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums text-slate-900"
                />
              </label>
            </div>
          </div>

          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {chunks.map((chunk, idx) => (
              <div
                key={idx}
                className="p-3 rounded-md bg-slate-50 border border-slate-200 space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                  <span className="font-semibold text-slate-700">
                    {selectedDoc}-{idx}
                  </span>
                  <span className="tabular-nums">
                    {chunk.split(/\s+/).length} words
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{chunk}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
