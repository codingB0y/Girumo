"use client";

import { useState, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  Clock,
  Info,
  Bug,
  Filter,
  Search,
  Download,
  TriangleAlert,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";

type LogEntry = {
  id: string;
  event: string;
  level: string;
  message?: string;
  tenantId?: string;
  tenantName?: string;
  /** Admin que fez a ação. Só o servidor de `/admin/logs` preenche. */
  actor?: string;
  createdAt: string;
};

type Pagination = {
  page: number;
  totalPages: number;
  totalCount: number;
  perPage: number;
};

type Filters = {
  level: string;
  tenant: string;
};

type Props = {
  logs: LogEntry[];
  tenants: Array<{ id: string; name: string }>;
  pagination: Pagination;
  filters: Filters;
};

const LEVEL_CONFIG: Record<string, { icon: typeof Info; bg: string; text: string; label: string }> = {
  debug: { icon: Bug, bg: "bg-slate-100", text: "text-slate-500", label: "Debug" },
  info: { icon: Info, bg: "bg-blue-50", text: "text-blue-500", label: "Info" },
  warn: { icon: TriangleAlert, bg: "bg-amber-50", text: "text-amber-500", label: "Warning" },
  error: { icon: TriangleAlert, bg: "bg-red-50", text: "text-red-500", label: "Error" },
};

export function AdminLogsClient({ logs, tenants, pagination, filters }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");

  function navigate(params: Record<string, string>) {
    const sp = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(params)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    router.push(`/admin/logs?${sp.toString()}`);
  }

  function handleLevelFilter(level: string) {
    navigate({ level: level === "all" ? "" : level, page: "1" });
  }

  function handleTenantFilter(tenant: string) {
    navigate({ tenant: tenant === "all" ? "" : tenant, page: "1" });
  }

  function handlePage(p: number) {
    navigate({ page: String(p) });
  }

  // Client-side search (within current page)
  const filtered = useMemo(() => {
    if (!search) return logs;
    const q = search.toLowerCase();
    return logs.filter((log) => {
      return (
        log.event.toLowerCase().includes(q) ||
        log.message?.toLowerCase().includes(q) ||
        log.tenantName?.toLowerCase().includes(q) ||
        log.actor?.toLowerCase().includes(q)
      );
    });
  }, [logs, search]);

  function handleExport() {
    const csv = [
      "timestamp,level,event,message,tenant,actor",
      ...filtered.map((l) =>
        `"${l.createdAt}","${l.level}","${l.event}","${l.message ?? ""}","${l.tenantName ?? ""}","${l.actor ?? ""}"`,
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `girumo-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Level pills */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => handleLevelFilter("all")}
          className={cn(
            "rounded-full px-3 py-1.5 font-data text-[11px] uppercase tracking-wider transition",
            filters.level === "all"
              ? "bg-cobalt-500/10 text-cobalt-500 ring-1 ring-cobalt-500/20"
              : "bg-white border border-volt-950/[0.06] text-aco/60 hover:bg-canvas-100/40",
          )}
        >
          Todos
        </button>
        {Object.entries(LEVEL_CONFIG).map(([level, config]) => (
          <button
            key={level}
            onClick={() => handleLevelFilter(filters.level === level ? "all" : level)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-data text-[11px] uppercase tracking-wider transition",
              filters.level === level
                ? `${config.bg} ${config.text} ring-2 ring-offset-1 ring-current/20`
                : "bg-white border border-volt-950/[0.06] text-aco/60 hover:bg-canvas-100/40",
            )}
          >
            <config.icon className="h-3 w-3" />
            {config.label}
          </button>
        ))}
      </div>

      {/* Filters bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-volt-950/[0.06] bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-2 text-aco/50">
          <Filter className="h-4 w-4" />
        </div>

        {/* Busca (client-side dentro da página) */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-aco/40" />
          <input
            type="text"
            placeholder="Filtrar eventos nesta página..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-volt-950/10 bg-canvas-100/30 py-2 pl-9 pr-3 font-data text-xs text-volt-950 placeholder:text-aco/40 focus:border-cobalt-500/30 focus:outline-none focus:ring-1 focus:ring-cobalt-500/20"
          />
        </div>

        {/* Tenant filter */}
        {tenants.length > 1 && (
          <select
            value={filters.tenant}
            onChange={(e) => handleTenantFilter(e.target.value)}
            className="rounded-lg border border-volt-950/10 bg-canvas-100/30 px-3 py-2 font-data text-xs text-volt-950 focus:border-cobalt-500/30 focus:outline-none"
          >
            <option value="all">Todos os tenants</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        )}

        {/* Export */}
        <button
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 rounded-lg border border-volt-950/10 bg-white px-3 py-2 font-data text-xs text-aco/60 transition hover:border-cobalt-500/20 hover:text-cobalt-500"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar
        </button>

        <span className="ml-auto font-data text-[11px] text-aco/45">
          {filtered.length} nesta página · {pagination.totalCount} total
        </span>
      </div>

      {/* Log list */}
      <div className="rounded-2xl border border-volt-950/[0.06] bg-white shadow-sm">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <Activity className="h-8 w-8 text-aco/25" />
            <p className="text-sm text-aco/50">Nenhum log corresponde aos filtros.</p>
          </div>
        ) : (
          <div className="divide-y divide-volt-950/[0.04]">
            {filtered.map((log) => {
              const config = LEVEL_CONFIG[log.level] ?? LEVEL_CONFIG.info;
              const Icon = config.icon;
              return (
                <div key={log.id} className="flex items-start gap-4 px-5 py-4 transition hover:bg-canvas-100/30">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${config.bg} ${config.text}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-volt-950">{log.event}</p>
                      <span className={`rounded-full px-1.5 py-0.5 font-data text-[9px] uppercase tracking-wider ${config.bg} ${config.text}`}>
                        {log.level}
                      </span>
                    </div>
                    {log.message && (
                      <p className="mt-0.5 truncate font-data text-[11px] text-aco/50">
                        {log.message}
                      </p>
                    )}
                    {log.tenantName && (
                      <p className="mt-0.5 font-data text-[10px] text-aco/40">
                        Tenant: {log.tenantName}
                      </p>
                    )}
                    {log.actor && (
                      <p className="mt-0.5 font-data text-[10px] text-aco/40">
                        Por: {log.actor}
                      </p>
                    )}
                  </div>
                  <span className="flex shrink-0 items-center gap-1.5 font-data text-[11px] text-aco/45">
                    <Clock className="h-3 w-3" />
                    {new Date(log.createdAt).toLocaleString("pt-BR", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Paginação */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="font-data text-[11px] text-aco/50">
            Página {pagination.page} de {pagination.totalPages} · {pagination.totalCount} total
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handlePage(pagination.page - 1)}
              disabled={pagination.page <= 1}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-volt-950/[0.06] bg-white text-aco transition hover:border-cobalt-500/20 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            {Array.from({ length: Math.min(pagination.totalPages, 7) }, (_, i) => {
              const p = i + 1;
              return (
                <button
                  key={p}
                  onClick={() => handlePage(p)}
                  className={cn(
                    "inline-flex h-9 w-9 items-center justify-center rounded-lg font-data text-xs transition",
                    p === pagination.page
                      ? "bg-cobalt-500 text-white"
                      : "border border-volt-950/[0.06] bg-white text-aco hover:border-cobalt-500/20",
                  )}
                >
                  {p}
                </button>
              );
            })}
            <button
              onClick={() => handlePage(pagination.page + 1)}
              disabled={pagination.page >= pagination.totalPages}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-volt-950/[0.06] bg-white text-aco transition hover:border-cobalt-500/20 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
