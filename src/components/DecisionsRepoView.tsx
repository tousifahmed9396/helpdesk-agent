import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2, Terminal } from 'lucide-react';
import type { RepoFile } from '../types';

const DECISION_MATRIX = [
  {
    fact: 'Category-to-owning-team mapping',
    layer: 'Structured Data / Ontology',
    reason:
      'Small, stable lookup table requiring exact routing; fuzzy RAG retrieval could misroute access issues to hardware.',
  },
  {
    fact: 'Classification labels & single-word output format',
    layer: 'System Prompt',
    reason:
      'Short behavioral contract governing LLM output format and fallback rules without retrieval latency.',
  },
  {
    fact: 'IT policy procedures (VPN, passwords, swollen battery)',
    layer: 'RAG Index (docs/*.md)',
    reason:
      '300–600 word prose manuals that change over time; top-3 chunk retrieval avoids bloating every prompt.',
  },
  {
    fact: 'Live ticket status & assignee (tickets.db)',
    layer: 'MCP Structured Tool',
    reason:
      'Mutable transactional state changes minute-by-minute; live SQLite query prevents stale vector reads.',
  },
  {
    fact: 'HTTP 4xx vs 5xx retry & backoff policy',
    layer: 'Deterministic Tool Code',
    reason:
      'Operational control flow belongs in tested Python/TS functions rather than probabilistic model reasoning.',
  },
];

const LOCAL_FILE_GUIDE = [
  {
    file: 'requirements.txt / requirements-ci.txt',
    role: 'Python packages (langgraph, langchain-google-genai, mcp, chromadb, pytest); CI skips heavy torch/sentence-transformers.',
    command: 'pip install -r requirements.txt',
  },
  {
    file: 'pytest.ini & .env.example',
    role: 'Sets pythonpath = . for src.* imports and documents GOOGLE_API_KEY + optional SQLite/status defaults.',
    command: 'cp .env.example .env',
  },
  {
    file: 'data/seed_db.py',
    role: 'Creates data/tickets.db SQLite database and inserts 5 sample IT support tickets.',
    command: 'python data/seed_db.py',
  },
  {
    file: 'src/agent.py',
    role: 'LangGraph StateGraph (classify, mcp_lookup, retrieve via ChromaDB, 4 handlers) using ChatGoogleGenerativeAI.',
    command: 'python -m src.agent',
  },
  {
    file: 'src/mcp_server/server.py & ticket_tools.py',
    role: 'Official FastMCP stdio server exposing get_ticket (SQLite) and check_service (exponential backoff on 5xx, no retry on 4xx).',
    command: 'python src/mcp_server/server.py',
  },
  {
    file: 'src/mcp_server/try_client.py',
    role: 'Spawns server.py over stdio using MultiServerMCPClient, lists reported tools, and calls get_ticket(1) & check_service().',
    command: 'python -m src.mcp_server.try_client',
  },
  {
    file: 'src/rag/chunking.py & experiments.py',
    role: 'Chunks docs/*.md and benchmarks ChromaDB minilm vs. bge_small embeddings at 100w and 300w across 15 policy questions.',
    command: 'python -m src.rag.experiments',
  },
  {
    file: 'tests/test_chunking.py & tests/test_agent_eval.py',
    role: 'Pytest suite: deterministic chunk/retry monkeypatch unit tests plus 25-case golden classification accuracy (>= 90%).',
    command: 'pytest -q',
  },
];

export const DecisionsRepoView: React.FC = () => {
  const [files, setFiles] = useState<RepoFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('README.md');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/repo/files')
      .then((r) => r.json())
      .then((d) => {
        setFiles(d.files || []);
      });
  }, []);

  const activeFile = files.find((f) => f.path === selectedPath) || files[0];

  const handleCopy = () => {
    if (!activeFile) return;
    navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Architecture Decisions &amp; Standalone Python Repo
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            Architectural rationale from <span className="font-mono text-slate-800">DECISIONS.md</span> alongside the runnable Python project (<span className="font-mono text-slate-800">langgraph</span>, <span className="font-mono text-slate-800">mcp</span>, <span className="font-mono text-slate-800">chromadb</span>, <span className="font-mono text-slate-800">pytest</span>). Download the complete archive to push directly to GitHub.
          </p>
        </div>

        <a
          href="/api/repo/download.zip"
          download="helpdesk-agent-python.zip"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Download Python Project (.zip)
        </a>
      </div>

      {/* File-by-File Local Run Guide */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-slate-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              How to Run Locally (File-by-File Guide)
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Python 3.11+ · see README.md for Web vs Python differences
          </span>
        </div>

        <div className="p-4 border-b border-slate-200 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
          <div>python3 -m venv .venv &amp;&amp; source .venv/bin/activate</div>
          <div>pip install -r requirements.txt</div>
          <div>cp .env.example .env  # set GOOGLE_API_KEY</div>
          <div>python data/seed_db.py &amp;&amp; python -m src.agent &amp;&amp; python -m src.mcp_server.try_client &amp;&amp; pytest -q</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/40">
                <th className="py-2.5 px-4 font-medium w-60">File</th>
                <th className="py-2.5 px-4 font-medium">Purpose</th>
                <th className="py-2.5 px-4 font-medium w-64">Local Command</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {LOCAL_FILE_GUIDE.map((row) => (
                <tr key={row.file} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                    {row.file}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{row.role}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-blue-700 whitespace-nowrap">
                    {row.command}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Decision Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <h2 className="text-sm font-semibold text-slate-900">
            Prompt vs. RAG Index vs. Ontology / Structured Data
          </h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2.5 px-4 font-medium">Fact / Knowledge Item</th>
              <th className="py-2.5 px-4 font-medium w-48">Placement Decision</th>
              <th className="py-2.5 px-4 font-medium">Engineering Rationale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {DECISION_MATRIX.map((item) => (
              <tr key={item.fact} className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-medium text-slate-900">
                  {item.fact}
                </td>
                <td className="py-3 px-4 font-mono text-blue-700 font-semibold">
                  {item.layer}
                </td>
                <td className="py-3 px-4 text-slate-600 leading-relaxed">
                  {item.reason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Python Repo Browser */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">
                Project Map ({files.length} files)
              </h2>
            </div>
          </div>
          <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {files.map((f) => {
              const active = f.path === activeFile?.path;
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedPath(f.path)}
                  className={`w-full text-left px-4 py-2.5 text-xs font-mono transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-900 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {f.path}
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <span className="text-xs font-mono font-semibold text-slate-900">
              {activeFile?.path || 'Loading...'}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </>
              )}
            </button>
          </div>
          <pre className="p-4 bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto max-h-[520px] leading-relaxed flex-1">
            {activeFile?.content || ''}
          </pre>
        </div>
      </div>
    </div>
  );
};
