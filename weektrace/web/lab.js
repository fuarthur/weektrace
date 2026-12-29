const el = id => document.getElementById(id);
const historyByRun = JSON.parse(el("data").textContent);
const series = Object.entries(historyByRun).map(([label, history]) => prepareRun(label, history));
const count = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const run = el("run");
const period = el("period");
const cursor = el("cursor");
const share = el("share");
const rolling = el("rolling");
const graph = el("graph");
const omit = el("omit");
const runButtons = [];
const weightButtons = [];
let study;
let visible;

function gapText(gap) {
  if (!gap) return "Both forecasts had the same average error.";
  const change = gap > 0 ? "fewer" : "more";
  return "Your forecast missed by " + decimal.format(Math.abs(gap)) + " " + change + " clicks per day.";
}

function renderSensitivity() {
  const others = study.runs.filter(item => item.label !== omit.value);
  const reduced = score(others.flatMap(item => item.rows));
  el("sensitivity").textContent = "Across the remaining " + others.length +
    " runs, the six-week average miss was " + decimal.format(reduced.mae) +
    " clicks per day for your forecast and " + decimal.format(reduced.repeat) + " for repeat.";
}

function renderStudy() {
  const wins = study.runs.filter(item => item.score.gap > 0).length;
  const ties = study.runs.filter(item => item.score.gap === 0).length;
  el("wins").textContent = "Your forecast beat repeat on " + wins + " of " + study.runs.length +
    " runs over six weeks." + (ties ? " The forecasts tied on " + ties + "." : "");
  const last = study.weeks.at(-1);
  el("total").textContent = decimal.format(study.score.mae);
  el("total-base").textContent = decimal.format(study.score.repeat);
  el("last").textContent = decimal.format(last.mae);
  el("last-base").textContent = decimal.format(last.repeat);
  el("last-result").textContent = last.gap === 0 ? "The forecasts tied in week 6." :
    (last.gap > 0 ? "Your forecast" : "Repeat") + " was closer by " +
    decimal.format(Math.abs(last.gap)) + " clicks per day in week 6.";
  renderSensitivity();
  study.runs.forEach((item, i) => {
    const button = runButtons[i];
    const detail = item.weeks.map(({gap}, week) => {
      const cell = button.children[week + 1];
      cell.className = gap === 0 ? "tie" : gap > 0 ? "win" : "loss";
      cell.textContent = gap === 0 ? "=" : gap > 0 ? "↓" : "↑";
      const comparison = gap === 0 ? "same error" :
        decimal.format(Math.abs(gap)) + (gap > 0 ? " lower" : " higher");
      cell.title = "Week " + (week + 1) + ", " + comparison;
      return cell.title;
    });
    button.setAttribute("aria-label", item.label + ". Daily error versus repeat. " + detail.join(". "));
  });
}

function updateCursor() {
  const index = Number(cursor.value);
  const day = visible[index];
  const distance = day.forecast - day.actual;
  el("day").textContent = day.day;
  el("actual").textContent = count.format(day.actual);
  el("forecast").textContent = count.format(day.forecast);
  el("miss").textContent = distance === 0 ? "Exact forecast." :
    count.format(Math.abs(distance)) + (Math.abs(distance) === 1 ? " click " : " clicks ") +
    (distance > 0 ? "too high" : "too low") + ".";
  cursor.setAttribute("aria-valuetext", "Day " + day.day + ", actual " + day.actual +
    ", forecast " + day.forecast + ", ridge share " + day.share + "%");
  cursor.style.setProperty("--position", index / (visible.length - 1) * 100 + "%");
  el("auto-label").textContent = "Week " + day.week + " ridge share";
  el("auto-share").textContent = day.share + "%";
  const cutoff = visible.find(row => row.week === day.week).day;
  el("history-note").textContent = "For this week, we used the best mix on the prior four weeks, days " +
    (cutoff - lookback) + " to " + (cutoff - 1) + ".";
  const point = el("curve").points.getItem(index);
  const prediction = el("estimate").points.getItem(index);
  el("guide").setAttribute("x1", point.x);
  el("guide").setAttribute("x2", point.x);
  for (const [id, pos] of [["observed-dot", point], ["forecast-dot", prediction]]) {
    el(id).setAttribute("cx", pos.x);
    el(id).setAttribute("cy", pos.y);
  }
}

function draw() {
  const width = graph.clientWidth;
  const height = graph.clientHeight;
  if (!width || !height) return;
  const start = 44;
  const end = width - 12;
  const bottom = height - 34;
  const max = Math.max(1, ...visible.flatMap(day => [day.ridge, day.repeat, day.actual]));
  const unit = 10 ** Math.floor(Math.log10(max / 4)) / 2;
  const step = Math.ceil(max / 4 / unit) * unit;
  const y = n => bottom - n / (step * 4) * (bottom - 20);
  const x = i => start + i * (end - start) / (visible.length - 1);
  const line = key => visible.map((day, i) => x(i) + "," + y(day[key])).join(" ");
  const svg = [`<svg viewBox="0 0 ${width} ${height}">
    <defs><linearGradient id="area" x2="0%" y2="100%">
      <stop stop-color="#58e8d9" stop-opacity=".42"/>
      <stop offset="1" stop-color="#58e8d9" stop-opacity=".02"/>
    </linearGradient></defs>`];
  for (let i = 0; i <= 4; i++) {
    const value = i * step;
    const label = value >= 1000 && value % 100 === 0 ? value / 1000 + "k" : value;
    svg.push(`<path d="M${start} ${y(value)}H${end}" stroke="#415971"/>
      <text x="35" y="${y(value) + 4}" text-anchor="end">${label}</text>`);
  }
  if (visible.length === horizon) {
    visible.forEach((day, i) =>
      svg.push(`<text x="${x(i)}" y="${height - 8}" text-anchor="middle">${day.day}</text>`)
    );
  } else {
    for (let i = 0; i < testWeeks; i++) {
      const center = x(i * horizon + 3);
      const edge = x(i * horizon - .5);
      if (i) svg.push(`<path d="M${edge} 20V${bottom}" stroke="#425970" stroke-dasharray="2 4"/>`);
      svg.push(`<text x="${center}" y="${height - 8}" text-anchor="middle">W${i + 1}</text>`);
    }
  }
  const actual = line("actual");
  svg.push(`<polygon points="${start},${bottom} ${actual} ${end},${bottom}" fill="url(#area)"/>
    <g stroke-linejoin="round" stroke-width="2.8" fill="none">
      <polyline id="curve" points="${actual}" stroke="var(--mint)"/>
      <polyline id="estimate" points="${line("forecast")}" stroke="var(--peach)" stroke-dasharray="6 4"/>
    </g>
    <line id="guide" y1="10" y2="${bottom + 4}" stroke="#f3f8ff" stroke-dasharray="3 3"/>
    <circle id="observed-dot" r="6" fill="var(--mint)" stroke="var(--sea)" stroke-width="2"/>
    <circle id="forecast-dot" r="5" fill="var(--peach)" stroke="var(--sea)" stroke-width="2"/>
  </svg>`);
  graph.innerHTML = svg.join("");
  updateCursor();
}

function largestMiss() {
  const errors = visible.map(day => Math.abs(day.forecast - day.actual));
  return errors.indexOf(Math.max(...errors));
}

function renderRun(jump = true) {
  const item = study.runs[run.selectedIndex];
  const week = Number(period.value);
  visible = week ? item.rows.filter(day => day.week === week) : item.rows;
  const current = week ? item.weeks[week - 1] : item.score;
  el("context").textContent = item.label + ", days " + visible[0].day + " to " + visible.at(-1).day;
  el("your-score").textContent = decimal.format(current.mae);
  el("repeat-score").textContent = decimal.format(current.repeat);
  const largest = Math.max(current.mae, current.repeat, 1);
  el("your-bar").style.width = current.mae / largest * 100 + "%";
  el("repeat-bar").style.width = current.repeat / largest * 100 + "%";
  el("result").textContent = gapText(current.gap);
  runButtons.forEach((button, i) => button.setAttribute("aria-pressed", i === run.selectedIndex));
  weightButtons.forEach((button, i) => {
    button.setAttribute("aria-pressed", i + 1 === week);
    button.querySelector("strong").textContent = item.rows[i * horizon].share + "%";
  });

  const tbody = el("values").tBodies[0];
  tbody.replaceChildren();
  for (const day of visible) {
    const row = tbody.insertRow();
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = day.day;
    row.append(heading);
    for (const value of [day.actual, day.ridge, day.repeat, day.share + "%", day.forecast,
      Math.abs(day.actual - day.forecast), Math.abs(day.actual - day.repeat)]) {
      row.insertCell().textContent = typeof value === "number" ? count.format(value) : value;
    }
  }
  cursor.max = visible.length - 1;
  if (jump) cursor.value = largestMiss();
  draw();
}

function renderMix(jump = false) {
  study = replay(series, rolling.checked ? null : Number(share.value));
  el("fixed").hidden = rolling.checked;
  el("automatic").hidden = !rolling.checked;
  el("percent").textContent = share.value + "%";
  share.style.setProperty("--position", share.value + "%");
  share.setAttribute("aria-valuetext", share.value + "% ridge, " + (100 - share.value) + "% repeat");
  renderStudy();
  renderRun(jump);
}

function reset() {
  run.value = "FFF 2013B";
  omit.value = run.value;
  period.value = "0";
  share.value = "100";
  el("manual").checked = true;
  document.querySelector(".daily").open = false;
  renderMix(true);
}

function exportCsv() {
  const mode = rolling.checked ? "rolling" : "fixed";
  const lines = [
    "module,presentation,week,origin,day,actual,repeat,ridge,policy,ridge_percent,forecast,absolute_error,repeat_error",
  ];
  for (const item of study.runs) {
    const [module, presentation] = item.label.split(" ");
    for (const day of item.rows) {
      lines.push([module, presentation, day.week, item.rows[(day.week - 1) * horizon].day,
        day.day, day.actual, day.repeat, day.ridge, mode, day.share, day.forecast,
        Math.abs(day.actual - day.forecast), Math.abs(day.actual - day.repeat)].join(","));
    }
  }
  const csv = new Blob([lines.join("\n") + "\n"], {type: "text/csv"});
  const anchor = document.createElement("a");
  anchor.download = "weektrace-" + (rolling.checked ? "rolling" : "ridge-" + share.value) + ".csv";
  anchor.href = URL.createObjectURL(csv);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  el("status").textContent = "Requested a CSV for all 22 runs.";
}

for (let i = 1; i <= testWeeks; i++) {
  period.add(new Option("Week " + i, i));
  const button = document.createElement("button");
  const description = document.createElement("span");
  description.className = "sr-only";
  description.textContent = " ridge share";
  button.append("W" + i + " ", document.createElement("strong"), description);
  button.onclick = () => {
    period.value = Number(period.value) === i ? "0" : String(i);
    renderRun();
  };
  weightButtons.push(button);
  el("weights").append(button);
}

const split = Math.ceil(series.length / 2);
for (const group of [series.slice(0, split), series.slice(split)]) {
  const column = document.createElement("div");
  const header = document.createElement("div");
  header.className = "grid-head";
  header.setAttribute("aria-hidden", "true");
  for (const text of ["Course run", ...weightButtons.map((_, i) => "W" + (i + 1))]) {
    const span = document.createElement("span");
    span.textContent = text;
    header.append(span);
  }
  column.append(header);
  for (const item of group) {
    run.add(new Option(item.label));
    omit.add(new Option(item.label));
    const button = document.createElement("button");
    const name = document.createElement("span");
    name.textContent = item.label;
    button.append(name);
    for (let i = 0; i < testWeeks; i++) button.append(document.createElement("b"));
    button.onclick = () => {
      run.value = item.label;
      period.value = "0";
      renderRun();
      run.focus({preventScroll: true});
      el("lab").scrollIntoView({block: "start"});
    };
    column.append(button);
    runButtons.push(button);
  }
  el("grid").append(column);
}

for (const button of document.querySelectorAll("[data-share]")) {
  button.onclick = () => {
    share.value = button.dataset.share;
    renderMix();
  };
}
el("manual").onchange = rolling.onchange = () => renderMix();
el("export").onclick = exportCsv;
el("reset").onclick = () => {
  reset();
  el("status").textContent = "Reset to the first example.";
};
run.onchange = period.onchange = () => renderRun();
omit.onchange = renderSensitivity;
share.oninput = () => renderMix();
cursor.oninput = updateCursor;
el("jump").onclick = () => {
  cursor.value = largestMiss();
  updateCursor();
};
function inspect(event) {
  const x = event.clientX - graph.getBoundingClientRect().left;
  const points = el("curve").points;
  cursor.value = Math.round((x - points.getItem(0).x) / (points.getItem(1).x - points.getItem(0).x));
  updateCursor();
}
graph.onpointerdown = event => {
  if (event.button !== 0) return;
  graph.setPointerCapture(event.pointerId);
  inspect(event);
};
graph.onpointermove = event => {
  if (graph.hasPointerCapture(event.pointerId)) inspect(event);
};
reset();
new ResizeObserver(draw).observe(graph);
