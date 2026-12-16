import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';

interface HealthPayload {
  checkedAt: string;
  database: {
    ok: boolean;
    detail: string;
    latencyMs: number;
  };
  gemini: {
    ok: boolean;
    status: 'reachable' | 'rate_limited' | 'error';
    detail: string;
    latencyMs: number;
  };
  statusApi: {
    ok: boolean;
    url: string;
    detail: string;
    latencyMs: number;
  };
}

export const HealthCheckPanel: React.FC = () => {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const runCheck = useCallback(async (refresh = false) => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(refresh ? '/api/health?refresh=1' : '/api/health');
      if (!res.ok) {
        throw new Error(`Health check returned HTTP ${res.status}`);
      }
      const data: HealthPayload = await res.json();
      setHealth(data);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Health check failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    runCheck(false);
  }, [runCheck]);

  return (
    <section
      aria-label="Health check"
      className="bg-white border border-slate-200 rounded-lg p-4 mb-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <h2 className="text-xs font-semibold text-slate-900">
            Health Check
          </h2>
          {health && (
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Checked {new Date(health.checkedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => runCheck(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Checking...' : 'Re-check'}
        </button>
      </div>

      {fetchError && (
        <p className="pt-3 text-xs text-red-700">{fetchError}</p>
      )}

      {!fetchError && loading && !health && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3">
          {['Database', 'Gemini API', 'Status API'].map((label) => (
            <div key={label} className="space-y-1.5 animate-pulse">
              <div className="h-3.5 w-24 bg-slate-200 rounded" />
              <div className="h-3 w-40 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      )}

      {health && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          {/* Database */}
          <div className="pt-2 md:pt-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                Database (SQLite)
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${
                  health.database.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {health.database.ok ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Reachable
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Unreachable
                  </>
                )}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
              {health.database.detail} · {health.database.latencyMs}ms
            </div>
          </div>

          {/* Gemini */}
          <div className="pt-3 md:pt-0 md:pl-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                Gemini API
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${
                  health.gemini.ok
                    ? 'text-emerald-700'
                    : health.gemini.status === 'rate_limited'
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              >
                {health.gemini.ok ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Reachable
                  </>
                ) : health.gemini.status === 'rate_limited' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Rate Limited
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Unreachable
                  </>
                )}
              </span>
            </div>
            <div
              className="text-[11px] text-slate-500 font-mono tabular-nums truncate"
              title={health.gemini.detail}
            >
              {health.gemini.detail} · {health.gemini.latencyMs}ms
            </div>
          </div>

          {/* Status API */}
          <div className="pt-3 md:pt-0 md:pl-4 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                Status API
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${
                  health.statusApi.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {health.statusApi.ok ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Reachable
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Unreachable
                  </>
                )}
              </span>
            </div>
            <div
              className="text-[11px] text-slate-500 font-mono tabular-nums truncate"
              title={health.statusApi.detail}
            >
              {health.statusApi.detail} · {health.statusApi.latencyMs}ms
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
