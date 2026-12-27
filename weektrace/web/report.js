"use strict";

const byId = id => document.getElementById(id);
const {summary, rows} = JSON.parse(byId("data").textContent);
const {runs, weeks, days_per_forecast: days} = summary;
const number = n => n.toLocaleString("en-US", {maximumFractionDigits: 1});
const precision = n => n.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const compact = n => n.toLocaleString("en-US", {notation: "compact", maximumFractionDigits: 1});
const shortCount = n => n < 100000 ? number(n) : compact(n);
const percentage = n => n === null ? "Undefined" : precision(100 * n) + "%";
const method = {ridge: "Ridge", repeat: "Repeat", mean: "Mean"};
const nameOf = run => run.module + " " + run.presentation;
const table = id => byId(id).tBodies[0];
const cell = (tr, value, tag = "td") => {
  const td = document.createElement(tag);
  if (tag === "th") td.scope = "row";
  td.textContent = value;
  tr.append(td);
};
const runPicker = byId("run");
const period = byId("period");
const baseline = byId("baseline");
const cursor = byId("cursor");
const plot = byId("plot");
let visible = [];
let points = [];

function renderScores() {
  for (const [key, label] of Object.entries(method)) {
    const score = summary.metrics[key];
    const tr = table("scores").insertRow();
    cell(tr, label, "th");
    cell(tr, precision(score.mae));
    cell(tr, percentage(score.wape));
  }
  const source = summary.source === "OULAD" ? "Open University" : "Custom data";
  byId("coverage").textContent = source + " · " + summary.origins + " weekly forecasts · " + number(rows.length) + " daily counts";
  if (summary.source !== "OULAD") byId("source").remove();
  if (summary.window === "previous") {
    byId("headline").textContent = "Earlier course click forecasts";
    byId("scope").textContent =
      "This exploratory check covers the six weeks before the final six complete weeks. Recorded clicks cannot establish learning outcomes.";
  }
}

function renderRuns() {
  const base = baseline.value;
  const ranked = runs.map((run, id) => ({
    id, name: nameOf(run), gap: run.metrics[base].mae - run.metrics.ridge.mae,
  })).sort((a, b) => a.gap - b.gap);
  const wins = ranked.filter(item => item.gap > 0).length;
  const last = weeks.at(-1);
  const count = runs.length + (runs.length === 1 ? " run" : " runs");
  const lastGap = last[base].mae - last.ridge.mae;
  const result = lastGap === 0 ? "The methods tied" :
    (lastGap > 0 ? "Ridge" : method[base]) + " had lower pooled error";
  const windowName = summary.window === "previous" ? "the preceding six weeks" : "the final six complete weeks";
  byId("finding").textContent = "Over " + windowName + ", ridge beat " +
    method[base].toLowerCase() + " on mean absolute error in " + wins + " of " + count +
    ". " + result + " in week six.";
  byId("left-label").textContent = method[base] + " closer";
  const max = Math.max(1, ...ranked.map(r => Math.abs(r.gap)));
  byId("runs").replaceChildren();
  for (const {id, name, gap} of ranked) {
    const button = document.createElement("button");
    button.dataset.id = id;
    const winner = gap > 0 ? "Ridge" : method[base];
    const label = gap === 0 ? "Equal errors" : winner + " closer by " + number(Math.abs(gap)) + " clicks per day";
    button.title = label;
    const text = document.createElement("span");
    text.textContent = name;
    const bar = document.createElement("span");
    bar.className = "bar " + (gap > 0 ? "ridge" : "base");
    const fill = document.createElement("i");
    fill.style[gap > 0 ? "left" : "right"] = "50%";
    fill.style.width = Math.abs(gap) / max * 50 + "%";
    bar.append(fill);
    const value = document.createElement("span");
    value.className = "gap " + (gap > 0 ? "ridge" : "base");
    value.textContent = gap === 0 ? "Tie" : shortCount(Math.abs(gap));
    const context = document.createElement("span");
    context.className = "sr-only";
    context.textContent = gap === 0 ? "" : " clicks per day. " + winner + " was closer.";
    button.append(text, bar, value, context);
    button.onclick = () => {
      runPicker.value = id;
      renderDetail();
      if (matchMedia("(max-width: 950px)").matches) {
        runPicker.focus();
        runPicker.scrollIntoView({block: "center"});
      }
    };
    byId("runs").append(button);
  }
  if (runPicker.selectedIndex < 0) runPicker.value = ranked[0].id;
}

function renderDetail() {
  const run = runs[Number(runPicker.value)];
  const base = baseline.value;
  for (const button of byId("runs").children) {
    button.setAttribute("aria-pressed", button.dataset.id === runPicker.value);
  }
  byId("course").textContent = nameOf(run);
  byId("baseline-label").textContent = method[base];
  byId("base-heading").textContent = method[base];
  byId("error-heading").textContent = method[base] + " error";
  const all = rows.filter(row => nameOf(row) === nameOf(run));
  const start = Number(period.value) * days;
  visible = period.value === "all" ? all : all.slice(start, start + days);
  const error = (row, key) => Math.abs(row.actual - row[key]);
  const mae = key => visible.reduce((sum, row) => sum + error(row, key), 0) / visible.length;
  byId("verdict").textContent = "Mean absolute error was " + number(mae("ridge")) +
    " clicks for ridge and " + number(mae(base)) + " for " + method[base].toLowerCase() +
    " on course days " + visible[0].day + " to " + visible.at(-1).day + ".";
  const tbody = table("values");
  tbody.replaceChildren();
  for (const row of visible) {
    const tr = tbody.insertRow();
    cell(tr, row.day, "th");
    for (const value of [row.actual, row.ridge, row[base], error(row, "ridge"), error(row, base)]) {
      cell(tr, number(value));
    }
  }
  cursor.max = visible.length - 1;
  const misses = visible.map(row => error(row, "ridge"));
  cursor.value = misses.indexOf(Math.max(...misses));

  draw();
}

function draw() {
  if (!visible.length) return;
  const width = plot.clientWidth;
  const left = 46;
  const end = width - 10;
  const top = 32;
  const bottom = 216;
  const mid = 294;
  const base = baseline.value;
  const keys = ["actual", "ridge", base];
  const max = Math.max(1, ...visible.flatMap(row => keys.map(key => row[key])));
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  const step = Math.ceil(max / 4 / unit) * unit;
  const y = n => bottom - n / (step * 4) * (bottom - top);
  const dx = (end - left) / (visible.length - 1);
  const x = i => left + i * dx;
  const deltas = visible.map(r => Math.abs(r.actual - r[base]) - Math.abs(r.actual - r.ridge));
  const biggest = Math.max(1, ...deltas.map(Math.abs));
  const svg = [];
  function line(x1, y1, x2, y2, color) {
    svg.push('<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + color + '"/>');
  }
  function label(px, py, text, anchor = "start") {
    svg.push('<text x="' + px + '" y="' + py + '" text-anchor="' + anchor + '">' + text + '</text>');
  }
  label(0, 15, "Daily clicks");
  for (let i = 0; i < visible.length; i += days) {
    const a = i === 0 ? left : x(i - .5);
    const b = i + days === visible.length ? end : x(i + days - .5);
    if (i / days % 2 === 0) {
      svg.push('<rect x="' + a + '" y="' + top + '" width="' + (b - a) + '" height="' + (bottom - top) + '" fill="#f2f5fb"/>');
    }
    if (visible.length > days) label((a + b) / 2, 234, "W" + (1 + i / days), "middle");
  }
  if (visible.length === days) visible.forEach((row, i) => label(x(i), 234, row.day, "middle"));
  for (let t = 0; t <= 4; t++) {
    line(left, y(step * t), end, y(step * t), "#d6deec");
    label(left - 6, y(step * t) + 4, compact(step * t), "end");
  }
  for (const key of [base, "ridge", "actual"]) {
    const points = visible.map((row, i) => x(i) + "," + y(row[key])).join(" ");
    const style = key === base ? 'stroke-dasharray="5 4" stroke="var(--orange)"' :
      key === "ridge" ? 'stroke="var(--blue)"' : 'stroke="var(--ink)"';
    svg.push('<polyline fill="none" stroke-width="2.3" stroke-linejoin="round" ' + style + ' points="' + points + '"/>');
  }
  label(0, 255, "Which forecast was closer?");
  label(left - 6, mid - 16, "Ridge", "end");
  label(left - 6, mid + 22, method[base], "end");
  line(left, mid, end, mid, "#9aaec4");
  const barWidth = Math.min(dx * .7, 17);
  deltas.forEach((delta, i) => {
    const height = Math.abs(delta) / biggest * 28;
    const color = delta > 0 ? "var(--blue)" : "var(--orange)";
    svg.push('<rect x="' + (x(i) - barWidth / 2) + '" y="' + (delta > 0 ? mid - height : mid) +
      '" width="' + barWidth + '" height="' + height + '" fill="' + color + '"/>');
  });
  svg.push('<line id="guide" stroke="#51627b" stroke-dasharray="3 3" y1="23" y2="324"/>');
  svg.push('<circle id="dot" r="4" fill="var(--ink)" stroke="white" stroke-width="1.5"/>');
  plot.innerHTML = '<svg aria-hidden="true" viewBox="0 0 ' + width + ' 328">' + svg.join("") + '</svg>';
  points = visible.map((row, i) => ({x: x(i), y: y(row.actual)}));
  inspectDay();
}

function inspectDay() {
  const i = Number(cursor.value);
  const row = visible[i];
  const point = points[i];
  byId("guide").setAttribute("x1", point.x);
  byId("guide").setAttribute("x2", point.x);
  byId("dot").setAttribute("cx", point.x);
  byId("dot").setAttribute("cy", point.y);
  const base = baseline.value;
  const gap = Math.abs(row.actual - row[base]) - Math.abs(row.actual - row.ridge);
  const winner = gap > 0 ? "Ridge" : method[base];
  const difference = gap === 0 ? "Both forecasts were equally close." :
    winner + " was closer by " + number(Math.abs(gap)) + (Math.abs(gap) === 1 ? " click." : " clicks.");
  byId("hint").textContent = difference + " The marker starts at the largest ridge error.";
  const values = [["Day", row.day], ["Observed", row.actual], ["Ridge", row.ridge], [method[base], row[base]]];
  byId("readout").innerHTML = values.map(([key, n]) => '<span>' + key + '<strong title="' + number(n) + '">' + shortCount(n) + '</strong></span>').join("");
  cursor.setAttribute("aria-valuetext", values.map(([key, n]) => key + " " + n).join(", "));
}

byId("download").onclick = () => {
  const csv = [Object.keys(rows[0]).join(","), ...rows.map(row => Object.values(row).join(","))].join("\n") + "\n";
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([csv], {type: "text/csv"}));
  anchor.download = "weektrace-" + summary.window + ".csv";
  anchor.click();
  URL.revokeObjectURL(anchor.href);
};

for (const [i, run] of runs.entries()) runPicker.add(new Option(nameOf(run), i));
runPicker.selectedIndex = -1;
period.add(new Option("All six weeks", "all"));
weeks.forEach((_, i) => period.add(new Option("Week " + (i + 1), i)));
period.onchange = runPicker.onchange = renderDetail;
baseline.onchange = () => {
  renderRuns();
  renderDetail();
};
cursor.oninput = inspectDay;
plot.onpointerdown = event => {
  const offset = event.clientX - plot.getBoundingClientRect().left;
  cursor.value = Math.round((offset - points[0].x) / (points[1].x - points[0].x));
  inspectDay();
};
window.addEventListener("resize", draw);
renderScores();
renderRuns();
renderDetail();
