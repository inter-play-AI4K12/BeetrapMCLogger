import {
  ArrowClockwise,
  BugBeetle,
  CalendarBlank,
  CaretDown,
  CaretRight,
  CheckCircle,
  Clipboard,
  DownloadSimple,
  Funnel,
  MagnifyingGlass,
  Play,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const RANGE_OPTIONS = [
  ["1", "Last hour"],
  ["6", "Last 6 hours"],
  ["24", "Last 24 hours"],
  ["168", "Last 7 days"],
  ["720", "Last 30 days"],
];

const REFRESH_OPTIONS = [
  ["0", "Off"],
  ["5", "5s"],
  ["10", "10s"],
  ["30", "30s"],
  ["60", "1m"],
];

function uniqueValues(records, key) {
  return [...new Set(records.map((record) => record[key]).filter(Boolean))].sort();
}

function recordText(record) {
  return [
    record.message,
    record.event_type,
    record.source,
    record.game_session_id,
    record.agent_session_id,
    record.interaction_id,
    record.participant_id,
    JSON.stringify(record.data ?? ""),
  ]
    .join(" ")
    .toLowerCase();
}

function summaryFor(record) {
  if (record.message) return record.message;
  const data = record.data;
  if (!data) return "No event payload";
  if (data.commands) {
    return data.commands
      .map((command) => `${command.type}(${(command.args || []).join(", ")})`)
      .join(" · ");
  }
  if (data.event?.event_type) {
    const rest = Object.entries(data.event)
      .filter(([key]) => key !== "event_type")
      .slice(0, 2)
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(" · ");
    return rest || data.event.event_type;
  }
  return Object.entries(data)
    .slice(0, 3)
    .map(([key, value]) => `${key}=${formatCompact(value)}`)
    .join(" · ");
}

function formatCompact(value) {
  if (value == null) return "null";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function shortId(value) {
  if (!value) return "—";
  return value.length > 17 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value;
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {
    const textArea = document.createElement("textarea");
    textArea.value = value;
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand("copy");
    textArea.remove();
  }
}

function localTime(value) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    fractionalSecondDigits: 3,
    hour12: false,
  }).format(new Date(value));
}

function groupRecords(records) {
  const groups = new Map();
  records.forEach((record) => {
    const key =
      record.interaction_id ||
      `single:${record.timestamp_ns}:${record.event_type}:${record.source}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        interactionId: record.interaction_id,
        records: [],
        latest: record.timestamp_ns,
      });
    }
    groups.get(key).records.push(record);
  });
  return [...groups.values()].sort((a, b) => Number(b.latest) - Number(a.latest));
}

function SelectControl({ label, value, onChange, options, wide = false }) {
  return (
    <label className={`control ${wide ? "control-wide" : ""}`}>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextControl({ label, value, onChange, placeholder }) {
  return (
    <label className="control text-control">
      <span>{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function SourceMark({ source }) {
  return <span className={`source-mark ${source === "fabricmc" ? "fabric" : "agent"}`} />;
}

function GroupRow({ group, selected, expanded, onToggle, onSelect }) {
  const isSingle = !group.interactionId;
  if (isSingle) {
    const record = group.records[0];
    return (
      <button
        className={`event-row ${selected === record ? "selected" : ""}`}
        onClick={() => onSelect(record)}
      >
        <time>{localTime(record.timestamp)}</time>
        <span className="source-cell">
          <SourceMark source={record.source} />
          {record.source}
        </span>
        <span className="event-type">{record.event_type}</span>
        <span className="summary">{summaryFor(record)}</span>
      </button>
    );
  }

  return (
    <section className="event-group">
      <button className="group-heading" onClick={onToggle}>
        {expanded ? <CaretDown size={16} /> : <CaretRight size={16} />}
        <span className="group-title">Interaction</span>
        <code title={group.interactionId}>{shortId(group.interactionId)}</code>
        <span className="group-meta">{group.records.length} events</span>
        <span className="group-count">{group.records.length}</span>
      </button>
      {expanded &&
        group.records.map((record) => (
          <button
            key={`${record.timestamp_ns}-${record.event_type}`}
            className={`event-row ${selected === record ? "selected" : ""}`}
            onClick={() => onSelect(record)}
          >
            <time>{localTime(record.timestamp)}</time>
            <span className="source-cell">
              <SourceMark source={record.source} />
              {record.source}
            </span>
            <span className="event-type">{record.event_type}</span>
            <span className="summary">{summaryFor(record)}</span>
          </button>
        ))}
    </section>
  );
}

function DetailValue({ value, copyable = false }) {
  if (!value) return <span className="muted">—</span>;
  return (
    <span className="detail-value">
      <code title={value}>{value}</code>
      {copyable && (
        <button className="icon-button tiny" onClick={() => copyText(value)}>
          <Clipboard size={14} />
          <span className="sr-only">Copy value</span>
        </button>
      )}
    </span>
  );
}

function Inspector({ record, tab, setTab, onClose }) {
  const [copied, setCopied] = useState(false);
  if (!record) {
    return (
      <aside className="inspector empty-inspector">
        <Funnel size={28} />
        <h2>Select an event</h2>
        <p>Choose a row to inspect its correlation IDs and complete JSON payload.</p>
      </aside>
    );
  }
  const pretty = JSON.stringify(record.raw, null, 2);
  const copyJson = async () => {
    await copyText(pretty);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };
  return (
    <aside className="inspector">
      <div className="inspector-heading">
        <div>
          <span className="eyebrow">Selected event</span>
          <h2>{record.event_type}</h2>
        </div>
        <button className="icon-button" onClick={onClose}>
          <X size={18} />
          <span className="sr-only">Close inspector</span>
        </button>
      </div>
      <div className="tabs">
        <button className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>
          Overview
        </button>
        <button className={tab === "json" ? "active" : ""} onClick={() => setTab("json")}>
          JSON
        </button>
        <button className="copy-button" onClick={copyJson}>
          {copied ? <CheckCircle size={16} /> : <Clipboard size={16} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {tab === "overview" ? (
        <div className="overview">
          <dl>
            <div>
              <dt>Time</dt>
              <dd>{new Date(record.timestamp).toLocaleString()}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd className="source-cell"><SourceMark source={record.source} />{record.source}</dd>
            </div>
            <div>
              <dt>Game session</dt>
              <dd><DetailValue value={record.game_session_id} copyable /></dd>
            </div>
            <div>
              <dt>Agent session</dt>
              <dd><DetailValue value={record.agent_session_id} copyable /></dd>
            </div>
            <div>
              <dt>Interaction ID</dt>
              <dd><DetailValue value={record.interaction_id} copyable /></dd>
            </div>
            <div>
              <dt>Participant</dt>
              <dd><DetailValue value={record.participant_id} copyable /></dd>
            </div>
          </dl>
          <section className="payload-summary">
            <h3>Event summary</h3>
            <p>{summaryFor(record)}</p>
          </section>
          {record.data && (
            <section className="data-grid">
              <h3>Payload fields</h3>
              {Object.entries(record.data).map(([key, value]) => (
                <div key={key}>
                  <span>{key}</span>
                  <code>{formatCompact(value)}</code>
                </div>
              ))}
            </section>
          )}
        </div>
      ) : (
        <pre className="json-view">{pretty}</pre>
      )}
    </aside>
  );
}

export function App() {
  const [records, setRecords] = useState([]);
  const [selected, setSelected] = useState(null);
  const [expanded, setExpanded] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [hours, setHours] = useState("24");
  const [limit, setLimit] = useState("1000");
  const [refreshSeconds, setRefreshSeconds] = useState("0");
  const [source, setSource] = useState("");
  const [eventType, setEventType] = useState("");
  const [gameSession, setGameSession] = useState("");
  const [agentSession, setAgentSession] = useState("");
  const [interactionId, setInteractionId] = useState("");
  const [participantId, setParticipantId] = useState("");
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("overview");
  const abortRef = useRef(null);

  const loadRecords = useCallback(async () => {
    abortRef.current?.abort();
    abortRef.current = new AbortController();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/logs?hours=${hours}&limit=${limit}`, {
        signal: abortRef.current.signal,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || payload.error || "Query failed");
      setRecords(payload.records);
      setLastUpdated(new Date());
      setSelected((current) => current || payload.records[0] || null);
    } catch (loadError) {
      if (loadError.name !== "AbortError") setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [hours, limit]);

  useEffect(() => {
    loadRecords();
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    const seconds = Number(refreshSeconds);
    if (!seconds) return undefined;
    const interval = window.setInterval(loadRecords, seconds * 1000);
    return () => window.clearInterval(interval);
  }, [refreshSeconds, loadRecords]);

  const options = useMemo(
    () => ({
      sources: uniqueValues(records, "source"),
      eventTypes: uniqueValues(records, "event_type"),
      gameSessions: uniqueValues(records, "game_session_id"),
      agentSessions: uniqueValues(records, "agent_session_id"),
      participants: uniqueValues(records, "participant_id"),
    }),
    [records],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return records.filter((record) => {
      if (source && record.source !== source) return false;
      if (eventType && record.event_type !== eventType) return false;
      if (gameSession && record.game_session_id !== gameSession) return false;
      if (agentSession && record.agent_session_id !== agentSession) return false;
      if (participantId && record.participant_id !== participantId) return false;
      if (interactionId && !record.interaction_id?.includes(interactionId)) return false;
      return !needle || recordText(record).includes(needle);
    });
  }, [
    records,
    source,
    eventType,
    gameSession,
    agentSession,
    participantId,
    interactionId,
    search,
  ]);

  const groups = useMemo(() => groupRecords(filtered), [filtered]);

  useEffect(() => {
    if (!selected || !filtered.includes(selected)) {
      setSelected(filtered[0] || null);
    }
  }, [filtered, selected]);

  useEffect(() => {
    const interactionGroups = groups.filter((group) => group.interactionId);
    setExpanded(new Set(interactionGroups.slice(0, 1).map((group) => group.key)));
  }, [records]);

  const clearFilters = () => {
    setSource("");
    setEventType("");
    setGameSession("");
    setAgentSession("");
    setInteractionId("");
    setParticipantId("");
    setSearch("");
  };

  const exportJsonl = () => {
    const body = filtered.map((record) => JSON.stringify(record.raw)).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([body], { type: "application/x-ndjson" }));
    link.download = `beetrap-logs-${new Date().toISOString().replaceAll(":", "-")}.jsonl`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><BugBeetle size={25} weight="fill" /></span>
          <div>
            <h1>BeeTrap Logs</h1>
            <span>Local Loki explorer</span>
          </div>
        </div>
        <div className="top-actions">
          <span className={`connection ${error ? "error" : ""}`}>
            <span />
            {error ? "Loki unavailable" : loading ? "Querying Loki" : "Loki connected"}
          </span>
          <button className="primary-button" onClick={loadRecords} disabled={loading}>
            {loading ? <ArrowClockwise className="spin" size={18} /> : <Play size={18} weight="fill" />}
            Run query
          </button>
          <label className="inline-select">
            <ArrowClockwise size={17} />
            <span>Auto-refresh</span>
            <select value={refreshSeconds} onChange={(event) => setRefreshSeconds(event.target.value)}>
              {REFRESH_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="secondary-button" onClick={exportJsonl} disabled={!filtered.length}>
            <DownloadSimple size={18} />
            Export JSONL
          </button>
        </div>
      </header>

      <section className="querybar">
        <label className="range-control">
          <span>Time range</span>
          <div><CalendarBlank size={18} /><select value={hours} onChange={(event) => setHours(event.target.value)}>
            {RANGE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></div>
        </label>
        <SelectControl label="Source" value={source} onChange={setSource} options={options.sources} />
        <SelectControl label="Event type" value={eventType} onChange={setEventType} options={options.eventTypes} />
        <SelectControl label="Game session" value={gameSession} onChange={setGameSession} options={options.gameSessions} wide />
        <SelectControl label="Agent session" value={agentSession} onChange={setAgentSession} options={options.agentSessions} wide />
        <TextControl label="Interaction ID" value={interactionId} onChange={setInteractionId} placeholder="Contains…" />
        <SelectControl label="Participant" value={participantId} onChange={setParticipantId} options={options.participants} />
        <label className="search-control">
          <span>Search</span>
          <div><MagnifyingGlass size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search logs…" /></div>
        </label>
        <button className="clear-button" onClick={clearFilters}>Clear</button>
      </section>

      {error && (
        <div className="error-banner">
          <WarningCircle size={20} weight="fill" />
          <div><strong>Could not load logs</strong><span>{error}</span></div>
          <button onClick={loadRecords}>Retry</button>
        </div>
      )}

      <section className={`workspace ${selected ? "" : "no-selection"}`}>
        <div className="event-panel">
          <div className="table-heading">
            <span>Time</span><span>Source</span><span>Event type</span><span>Summary</span>
          </div>
          <div className="event-list">
            {!loading && !groups.length && (
              <div className="empty-state">
                <MagnifyingGlass size={30} />
                <h2>No matching events</h2>
                <p>Try widening the time range or clearing a filter.</p>
              </div>
            )}
            {groups.map((group) => (
              <GroupRow
                key={group.key}
                group={group}
                selected={selected}
                expanded={expanded.has(group.key)}
                onToggle={() => setExpanded((current) => {
                  const next = new Set(current);
                  next.has(group.key) ? next.delete(group.key) : next.add(group.key);
                  return next;
                })}
                onSelect={(record) => { setSelected(record); setTab("overview"); }}
              />
            ))}
          </div>
          <footer className="statusbar">
            <span>Showing {filtered.length.toLocaleString()} of {records.length.toLocaleString()} events</span>
            <span>{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : "Not queried yet"}</span>
            <label>Limit <select value={limit} onChange={(event) => setLimit(event.target.value)}>
              {["250", "500", "1000", "2500", "5000"].map((value) => <option key={value}>{value}</option>)}
            </select></label>
          </footer>
        </div>
        <Inspector record={selected} tab={tab} setTab={setTab} onClose={() => setSelected(null)} />
      </section>
    </main>
  );
}
