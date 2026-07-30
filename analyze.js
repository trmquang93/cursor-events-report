/**
 * Parse Cursor usage-events CSV and build report aggregates.
 */

function parseCSV(text) {
  const rows = [];
  let i = 0;
  const len = text.length;

  function readRow() {
    const fields = [];
    let field = "";
    let inQuotes = false;

    while (i < len) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i++;
          continue;
        }
        field += ch;
        i++;
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
        i++;
        continue;
      }
      if (ch === ",") {
        fields.push(field);
        field = "";
        i++;
        continue;
      }
      if (ch === "\n") {
        fields.push(field);
        i++;
        return fields;
      }
      if (ch === "\r") {
        fields.push(field);
        i++;
        if (text[i] === "\n") i++;
        return fields;
      }
      field += ch;
      i++;
    }

    if (field.length || fields.length) {
      fields.push(field);
      return fields;
    }
    return null;
  }

  const header = readRow();
  if (!header) throw new Error("CSV is empty.");

  const cols = header.map((h) => h.trim());
  while (i < len) {
    const fields = readRow();
    if (!fields) break;
    if (fields.length === 1 && fields[0] === "") continue;
    const row = {};
    cols.forEach((c, idx) => {
      row[c] = fields[idx] ?? "";
    });
    rows.push(row);
  }
  return { columns: cols, rows };
}

function toInt(v) {
  const n = parseInt(String(v ?? "").replace(/,/g, "").trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

function fmtTokens(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function shortModel(name) {
  return String(name || "unknown")
    .replace(/^cursor-/, "")
    .replace(/-thinking-high$/, "");
}

function analyzeUsageCSV(text, filename = "usage.csv") {
  const { columns, rows } = parseCSV(text);

  const required = [
    "Date",
    "Model",
    "Input (w/o Cache Write)",
    "Cache Read",
    "Output Tokens",
    "Total Tokens",
  ];
  const missing = required.filter((c) => !columns.includes(c));
  if (missing.length) {
    throw new Error(
      `Missing columns: ${missing.join(", ")}. Export a Cursor usage-events CSV.`
    );
  }
  if (!rows.length) throw new Error("No events found in the CSV.");

  let totalTokens = 0;
  let totalInput = 0;
  let totalOutput = 0;
  let totalCacheRead = 0;
  let totalCacheWrite = 0;
  let cloudAgent = 0;
  let onDemand = 0;
  let included = 0;

  const models = new Map();
  const kinds = new Map();
  const days = new Map();
  const hours = new Map();
  const events = [];

  for (const r of rows) {
    const dateStr = r.Date;
    const dt = new Date(dateStr);
    if (Number.isNaN(dt.getTime())) continue;

    const model = r.Model || "unknown";
    const kind = r.Kind || "unknown";
    const input = toInt(r["Input (w/o Cache Write)"]);
    const cacheWrite = toInt(r["Input (w/ Cache Write)"]);
    const cacheRead = toInt(r["Cache Read"]);
    const output = toInt(r["Output Tokens"]);
    const total = toInt(r["Total Tokens"]);

    totalTokens += total;
    totalInput += input;
    totalOutput += output;
    totalCacheRead += cacheRead;
    totalCacheWrite += cacheWrite;
    if (r["Cloud Agent ID"]) cloudAgent += 1;
    if (kind === "On-Demand") onDemand += 1;
    if (kind === "Included") included += 1;

    kinds.set(kind, (kinds.get(kind) || 0) + 1);

    if (!models.has(model)) {
      models.set(model, {
        model,
        count: 0,
        total: 0,
        output: 0,
        input: 0,
        cacheRead: 0,
      });
    }
    const m = models.get(model);
    m.count += 1;
    m.total += total;
    m.output += output;
    m.input += input;
    m.cacheRead += cacheRead;

    const dayKey = `${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
      dt.getUTCDate()
    ).padStart(2, "0")}`;
    const dayFull = dt.toISOString().slice(0, 10);
    if (!days.has(dayFull)) {
      days.set(dayFull, {
        date: dayKey,
        full: dayFull,
        count: 0,
        total: 0,
        input: 0,
        output: 0,
      });
    }
    const d = days.get(dayFull);
    d.count += 1;
    d.total += total;
    d.input += input;
    d.output += output;

    const hourKey = String(dt.getUTCHours()).padStart(2, "0");
    if (!hours.has(hourKey)) {
      hours.set(hourKey, { h: hourKey, count: 0, total: 0, output: 0 });
    }
    const h = hours.get(hourKey);
    h.count += 1;
    h.total += total;
    h.output += output;

    events.push({
      date: dateStr,
      model,
      total,
      output,
      cacheRead,
      cost: r.Cost || "",
      cloud: Boolean(r["Cloud Agent ID"]),
    });
  }

  const eventCount = rows.length;
  const exclCache = totalInput + totalOutput;
  const daily = [...days.values()].sort((a, b) => a.full.localeCompare(b.full));
  const hourly = [...hours.values()].sort((a, b) => a.h.localeCompare(b.h));

  const modelsByEvents = [...models.values()]
    .sort((a, b) => b.count - a.count)
    .map((m) => ({
      model: m.model,
      count: m.count,
      pct: eventCount ? +((m.count / eventCount) * 100).toFixed(1) : 0,
      totalM: +(m.total / 1e6).toFixed(1),
      outputM: +(m.output / 1e6).toFixed(2),
      total: m.total,
      output: m.output,
    }));

  const topModelsForPie = modelsByEvents.slice(0, 6);
  const otherTotal = modelsByEvents
    .slice(6)
    .reduce((s, m) => s + m.total, 0);
  const modelsByTokens = [
    ...topModelsForPie.map((m) => ({
      label: shortModel(m.model).replace(/-thinking$/, ""),
      value: +(m.total / 1e6).toFixed(1),
    })),
  ];
  if (otherTotal > 0) {
    modelsByTokens.push({
      label: "other",
      value: +(otherTotal / 1e6).toFixed(1),
    });
  }

  // Merge tiny pie labels: use friendlier names for known models
  modelsByTokens.forEach((m) => {
    if (m.label.includes("opus-5")) m.label = "opus-5-thinking";
  });

  const kindSlices = [...kinds.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);

  const topEvents = [...events]
    .sort((a, b) => b.total - a.total)
    .slice(0, 8)
    .map((e, idx) => {
      const dt = new Date(e.date);
      const when = dt.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "UTC",
      });
      let note = "";
      if (idx === 0) note = "Largest single request";
      return {
        date: when,
        model: e.model,
        totalM: +(e.total / 1e6).toFixed(1),
        outputK: +(e.output / 1e3).toFixed(1),
        note,
      };
    });

  // Peak annotations
  const peakInputDay = daily.reduce(
    (best, d) => (!best || d.input > best.input ? d : best),
    null
  );
  const peakOutputDay = daily.reduce(
    (best, d) => (!best || d.output > best.output ? d : best),
    null
  );
  const peakTotalDay = daily.reduce(
    (best, d) => (!best || d.total > best.total ? d : best),
    null
  );
  const peakEventDay = daily.reduce(
    (best, d) => (!best || d.count > best.count ? d : best),
    null
  );
  const peakHour = hourly.reduce(
    (best, h) => (!best || h.total > best.total ? h : best),
    null
  );

  const topModel = modelsByEvents[0];
  const cachePct =
    totalTokens > 0 ? ((totalCacheRead / totalTokens) * 100).toFixed(0) : "0";

  const minDate = daily[0]?.full;
  const maxDate = daily[daily.length - 1]?.full;

  return {
    filename,
    generatedAt: new Date().toISOString(),
    eventCount,
    dateRange: minDate && maxDate ? `${minDate} → ${maxDate}` : "",
    stats: {
      events: eventCount.toLocaleString(),
      totalIncl: fmtTokens(totalTokens),
      totalExcl: fmtTokens(exclCache),
      input: fmtTokens(totalInput),
      output: fmtTokens(totalOutput),
    },
    composition: {
      cacheRead: totalCacheRead / 1e6,
      input: totalInput / 1e6,
      output: totalOutput / 1e6,
      cacheWrite: totalCacheWrite / 1e6,
      cacheReadLabel: fmtTokens(totalCacheRead),
      inputLabel: fmtTokens(totalInput),
      outputLabel: fmtTokens(totalOutput),
      cacheWriteLabel: fmtTokens(totalCacheWrite),
      cachePct: totalTokens
        ? ((totalCacheRead / totalTokens) * 100).toFixed(1)
        : "0",
      inputPct: totalTokens
        ? ((totalInput / totalTokens) * 100).toFixed(1)
        : "0",
      outputPct: totalTokens
        ? ((totalOutput / totalTokens) * 100).toFixed(1)
        : "0",
      cacheWritePct: totalTokens
        ? ((totalCacheWrite / totalTokens) * 100).toFixed(1)
        : "0",
      totalLabel: fmtTokens(totalTokens),
    },
    daily: daily.map((d) => ({
      date: d.date,
      count: d.count,
      totalM: +(d.total / 1e6).toFixed(1),
      inputM: +(d.input / 1e6).toFixed(2),
      outputM: +(d.output / 1e6).toFixed(3),
    })),
    hourly: hourly.map((h) => ({
      h: h.h,
      count: h.count,
      totalM: +(h.total / 1e6).toFixed(1),
    })),
    modelsByEvents,
    modelsByTokens,
    kindSlices,
    topEvents,
    meta: {
      cloudAgent,
      onDemand,
      included,
      cachePct,
      topModelName: topModel?.model ?? "—",
      topModelCount: topModel?.count ?? 0,
      topModelTokenPct: totalTokens
        ? +(((topModel?.total || 0) / totalTokens) * 100).toFixed(0)
        : 0,
      peakInputDay,
      peakOutputDay,
      peakTotalDay,
      peakEventDay,
      peakHour,
    },
  };
}

window.UsageReport = { parseCSV, analyzeUsageCSV, fmtTokens, shortModel };
