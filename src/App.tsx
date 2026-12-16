import React, { useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  Database,
  FileCode2,
  GitBranch,
  Menu,
  X,
} from 'lucide-react';
import { TriageAgentView } from './components/TriageAgentView';
import { McpToolsView } from './components/McpToolsView';
import { RagLabView } from './components/RagLabView';
import { EvalSuiteView } from './components/EvalSuiteView';
import { DecisionsRepoView } from './components/DecisionsRepoView';
import { HealthCheckPanel } from './components/HealthCheckPanel';

type TabId = 'agent' | 'mcp' | 'rag' | 'eval' | 'repo';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'agent', label: 'Triage Agent', icon: GitBranch },
  { id: 'mcp', label: 'MCP Tools', icon: Database },
  { id: 'rag', label: 'RAG Lab', icon: BookOpen },
  { id: 'eval', label: 'Evaluation Suite', icon: CheckSquare },
  { id: 'repo', label: 'Decisions & Repo', icon: FileCode2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('agent');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queuedTicket, setQueuedTicket] = useState<string | undefined>(undefined);

  const activeLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Triage Agent';

  const handleSendTicketToAgent = (ticketText: string) => {
    setQueuedTicket(ticketText);
    setActiveTab('agent');
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden md:flex md:w-[248px] md:shrink-0 flex-col bg-white border-r border-slate-200">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Helpdesk Agent
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Project Phases</div>
          <div>LangGraph · MCP · RAG · CI</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold tracking-tight text-slate-900">
                Helpdesk Agent
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb left, 1 primary CTA right */}
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 truncate">
              <span className="whitespace-nowrap">Helpdesk Agent</span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 whitespace-nowrap truncate">
                {activeLabel}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('agent')}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Triage Console
          </button>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-6xl mx-auto px-6 py-8">
            <HealthCheckPanel />
            {activeTab === 'agent' && (
              <TriageAgentView
                externalTicket={queuedTicket}
                onClearExternal={() => setQueuedTicket(undefined)}
              />
            )}
            {activeTab === 'mcp' && (
              <McpToolsView onSendTicketToAgent={handleSendTicketToAgent} />
            )}
            {activeTab === 'rag' && <RagLabView />}
            {activeTab === 'eval' && <EvalSuiteView />}
            {activeTab === 'repo' && <DecisionsRepoView />}
          </div>
        </main>
      </div>
    </div>
  );
}
