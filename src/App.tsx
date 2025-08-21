import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, Settings2, TrendingDown, TrendingUp, X, ShieldAlert, CheckCircle2, ClipboardCheck } from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import.meta.env.VITE_FMP_API_KEY; // Ensure Vite env is loaded

// ---------- Types ----------
interface QuoteRow {
  symbol: string;
  name?: string;
  price: number;
  change: number; // absolute change
  changesPercentage: number; // e.g., -0.23 means -0.23%
  timestamp?: number; // unix seconds
}

interface HistoryPoint {
  date: string; // YYYY-MM-DD
  close: number;
}

// ---------- API Key Management ----------
function getEnvApiKey(): string | undefined {
  try {
    // Vite-style env
    const v = (import.meta as any)?.env?.VITE_FMP_API_KEY;
    if (typeof v === "string" && v.trim()) return v.trim();
  } catch {}
  return undefined;
}

function useFmpApiKey() {
  const envKey = getEnvApiKey();
  const [apiKey, setApiKeyState] = useState<string>(() => {
    const ls = localStorage.getItem("fmp_api_key");
    if (ls && ls.trim()) return ls.trim();
    if (envKey) return envKey;
    return "demo"; // last-resort fallback (may be rate-limited)
  });
  const [source, setSource] = useState<"User Input" | "Default" | "demo">(() => {
    const ls = localStorage.getItem("fmp_api_key");
    if (ls && ls.trim()) return "User Input";
    if (envKey) return "Default";
    return "demo";
  });

  function setApiKey(next: string) {
    const v = (next || "").trim();
    if (v) {
      localStorage.setItem("fmp_api_key", v);
      setSource("User Input");
      setApiKeyState(v);
    } else {
      // Clear to fall back to env/demo
      localStorage.removeItem("fmp_api_key");
      if (envKey) {
        setSource("Default");
        setApiKeyState(envKey);
      } else {
        setSource("demo");
        setApiKeyState("demo");
      }
    }
  }

  return { apiKey, setApiKey, source };
}

// ---------- API Builders ----------
function fmpUrls(apiKey: string) {
  return {
    quote: (symbols: string[]) =>
      `https://financialmodelingprep.com/api/v3/quote/${symbols.join(",")}?apikey=${apiKey}`,
    history: (symbol: string, days = 60) =>
      `https://financialmodelingprep.com/api/v3/historical-price-full/${symbol}?serietype=line&timeseries=${days}&apikey=${apiKey}`,
  } as const;
}

// ---------- Formatting ----------
const fmt = {
  price(n: number | undefined) {
    if (n == null || Number.isNaN(n)) return "—";
    return n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n.toFixed(2);
  },
  pct(n: number | undefined) {
    if (n == null || Number.isNaN(n)) return "—";
    return `${n.toFixed(2)}%`;
  },
  time(ts?: number) {
    if (!ts) return "—";
    const d = new Date(ts * 1000);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  },
};

// ---------- Components ----------
export default function App() {
  const { apiKey, setApiKey, source } = useFmpApiKey();
  const FMP = fmpUrls(apiKey);

  const [symbols, setSymbols] = useState<string[]>(["AAPL", "MSFT", "GOOGL", "AMZN", "NVDA", "TSLA"]);
  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sortKey, setSortKey] = useState<keyof QuoteRow>("symbol");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  async function fetchQuotes() {
    if (!symbols.length) {
      setQuotes([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const url = FMP.quote(symbols);
      const res = await fetch(url);
      if (!res.ok) {
        // Provide more helpful guidance on 401
        if (res.status === 401) {
          throw new Error(
            "HTTP 401: Your FMP API key is missing or invalid. Paste a valid key in API Key (top-right)."
          );
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as any[];
      const rows: QuoteRow[] = (data || []).map((d) => ({
        symbol: d.symbol,
        name: d.name,
        price: Number(d.price),
        change: Number(d.change),
        changesPercentage: Number(d.changesPercentage),
        timestamp: Number(d.timestamp),
      }));
      setQuotes(rows);
    } catch (e: any) {
      console.error(e);
      setQuotes([]); // avoid stale data rendering if call failed
      setError(e?.message || "Failed to fetch quotes");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchQuotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbols.join(","), apiKey]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(fetchQuotes, 30_000); // 30s
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRefresh, symbols.join(","), apiKey]);

  const sorted = useMemo(() => {
    const copy = [...quotes];
    copy.sort((a, b) => {
      const av = a[sortKey] as any;
      const bv = b[sortKey] as any;
      let cmp = 0;
      if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
      else cmp = String(av ?? "").localeCompare(String(bv ?? ""));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [quotes, sortKey, sortDir]);

  function onAddSymbol() {
    const raw = query.trim().toUpperCase();
    if (!raw) return;
    const next = Array.from(new Set([...symbols, ...raw.split(/[\,\s]+/).filter(Boolean)]));
    setSymbols(next);
    setQuery("");
  }

  function onRemove(sym: string) {
    setSymbols((prev) => prev.filter((s) => s !== sym));
    if (selected === sym) setSelected(null);
  }

  function toggleSort(key: keyof QuoteRow) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  const usingDemo = source === "demo";

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 text-slate-900">
      <div className="mx-auto max-w-6xl px-4 py-8">
        {/* Header */}
        <div className="mb-6 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text text-transparent">StockBoard</span>
          </h1>
          <div className="flex items-center gap-2">
            <label className="mr-2 hidden items-center gap-2 text-sm sm:flex">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Auto refresh (30s)
            </label>
            <button
              onClick={fetchQuotes}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium shadow-sm hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            <SettingsMenu apiKey={apiKey} setApiKey={setApiKey} source={source} />
          </div>
        </div>

        {/* Info banners */}
        {usingDemo && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <ShieldAlert className="mt-0.5 h-4 w-4" />
            <div>
              Using <span className="font-semibold">demo</span> API key. You may hit limits or see 401 errors. Paste your own FMP key via <span className="font-semibold">Settings</span> or set <code className="rounded bg-slate-100 px-1">VITE_FMP_API_KEY</code> in your env.
            </div>
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <span className="font-semibold">Request failed:</span> {error}
          </div>
        )}

        {/* Search/Add */}
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onAddSymbol()}
              placeholder="Add tickers (e.g., META, AMD) — comma or space separated"
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none ring-indigo-500 focus:ring-2"
            />
          </div>
          <button
            onClick={onAddSymbol}
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-indigo-700"
          >
            Add
          </button>
        </div>

        {/* Watchlist Pills */}
        <div className="mb-4 flex flex-wrap gap-2">
          {symbols.map((s) => (
            <span key={s} className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-medium shadow">
              {s}
              <button onClick={() => onRemove(s)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" aria-label={`Remove ${s}`}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>

        {/* Table */}
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <Th label="Symbol" onClick={() => toggleSort("symbol")} active={sortKey === "symbol"} dir={sortDir} />
                <Th label="Name" onClick={() => toggleSort("name" as any)} active={sortKey === "name"} dir={sortDir} />
                <Th label="Price" onClick={() => toggleSort("price")} active={sortKey === "price"} dir={sortDir} />
                <Th label="Change" onClick={() => toggleSort("change")} active={sortKey === "change"} dir={sortDir} />
                <Th label="Change %" onClick={() => toggleSort("changesPercentage")} active={sortKey === "changesPercentage"} dir={sortDir} />
                <Th label="Updated" onClick={() => toggleSort("timestamp")} active={sortKey === "timestamp"} dir={sortDir} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    <div className="mx-auto h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-500" />
                    <div className="mt-2 text-xs">Loading latest quotes…</div>
                  </td>
                </tr>
              ) : sorted.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">No symbols. Add a ticker above to begin.</td>
                </tr>
              ) : (
                sorted.map((q) => {
                  const up = (q.changesPercentage ?? 0) >= 0;
                  return (
                    <tr
                      key={q.symbol}
                      onClick={() => setSelected(q.symbol)}
                      className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">{q.symbol}</td>
                      <td className="max-w-[18rem] truncate px-4 py-3 text-slate-700">{q.name || "—"}</td>
                      <td className="px-4 py-3 tabular-nums">${fmt.price(q.price)}</td>
                      <td className="px-4 py-3 tabular-nums">{Number.isFinite(q.change) ? q.change.toFixed(2) : "—"}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${
                            up ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                          {fmt.pct(q.changesPercentage)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{fmt.time(q.timestamp)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Detail panel with chart */}
        <div className="mt-6">
          {selected ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-semibold">{selected} • Last 60 trading days</h2>
                <button
                  onClick={() => setSelected(null)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
              <SymbolChart symbol={selected} apiKey={apiKey} />
            </div>
          ) : (
            <p className="text-center text-sm text-slate-500">Click a row to view a price chart.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Th({ label, onClick, active, dir }: { label: string; onClick: () => void; active: boolean; dir: "asc" | "desc" }) {
  return (
    <th onClick={onClick} className="select-none px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 hover:bg-slate-100">
      <div className="flex items-center gap-1">
        {label}
        <span className={`text-slate-400 ${active ? "opacity-100" : "opacity-0"}`}>{dir === "asc" ? "▲" : "▼"}</span>
      </div>
    </th>
  );
}

function SettingsMenu({ apiKey, setApiKey, source }: { apiKey: string; setApiKey: (k: string) => void; source: string }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(apiKey);

  useEffect(() => setValue(apiKey), [apiKey]);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium shadow-sm hover:bg-slate-50"
      >
        <Settings2 className="h-4 w-4" /> API Key
      </button>
      {open && (
        <div className="absolute right-0 z-10 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg">
          <div className="mb-2 text-slate-600">Financial Modeling Prep API key</div>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste your FMP API key"
            className="mb-2 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 outline-none ring-indigo-500 focus:ring-2"
          />
          <div className="mb-2 text-xs text-slate-500">Current source: <span className="font-medium">{source}</span></div>
          <div className="flex items-center justify-end gap-2">
            <button onClick={() => setOpen(false)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs hover:bg-slate-50">Close</button>
            <button
              onClick={() => {
                setApiKey(value);
                setOpen(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <ClipboardCheck className="h-3.5 w-3.5" /> Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function SymbolChart({ symbol, apiKey }: { symbol: string; apiKey: string }) {
  const [data, setData] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    async function run() {
      setLoading(true);
      setError(null);
      try {
        const url = fmpUrls(apiKey).history(symbol, 90);
        const res = await fetch(url);
        if (!res.ok) {
          if (res.status === 401) {
            throw new Error(
              "HTTP 401: Your FMP API key is missing or invalid. Paste a valid key in Settings or set VITE_FMP_API_KEY."
            );
          }
          throw new Error(`HTTP ${res.status}`);
        }
        const json = await res.json();
        const hist = (json?.historical || []) as any[];
        const points: HistoryPoint[] = hist.map((h) => ({ date: h.date, close: Number(h.close) })).reverse();
        if (alive) setData(points);
      } catch (e: any) {
        if (alive) setError(e?.message || "Failed to load history");
      } finally {
        if (alive) setLoading(false);
      }
    }
    run();
    return () => {
      alive = false;
    };
  }, [symbol, apiKey]);

  if (loading)
    return (
      <div className="flex h-56 items-center justify-center text-sm text-slate-500">
        <div className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
        Loading chart…
      </div>
    );
  if (error)
    return (
      <div className="h-56 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{error}</div>
    );
  if (!data.length) return <div className="h-56 text-center text-sm text-slate-500">No data.</div>;

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 10, bottom: 10, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} minTickGap={24} />
          <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={45} />
          <Tooltip contentStyle={{ fontSize: 12 }} formatter={(v: any) => [`$${fmt.price(v as number)}`, "Close"]} />
          <Line type="monotone" dataKey="close" dot={false} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
