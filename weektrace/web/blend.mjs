const horizon = 7;
const testWeeks = 6;
const lookback = 4 * horizon;

export function blend(day, share) {
  return Math.round((share * day.ridge + (100 - share) * day.repeat) / 100);
}

function fit(history) {
  let best = 0;
  let smallest = Infinity;
  for (let share = 0; share <= 100; share += 5) {
    const error = history.reduce((sum, day) => sum + Math.abs(day.actual - blend(day, share)), 0);
    if (error < smallest) {
      best = share;
      smallest = error;
    }
  }
  return best;
}

export function prepareRun(label, history) {
  const rows = [];
  for (let start = history.length - testWeeks * horizon; start < history.length; start += horizon) {
    const priorShare = fit(history.slice(start - lookback, start));
    const week = 1 + rows.length / horizon;
    for (const day of history.slice(start, start + horizon)) {
      rows.push({...day, week, priorShare});
    }
  }
  return {label, rows};
}

function score(rows) {
  let forecast = 0;
  let baseline = 0;
  for (const day of rows) {
    forecast += Math.abs(day.actual - day.forecast);
    baseline += Math.abs(day.actual - day.repeat);
  }
  return {
    mae: forecast / rows.length,
    repeat: baseline / rows.length,
    gap: (baseline - forecast) / rows.length,
  };
}

function summarize(rows) {
  const weeks = Array.from({length: testWeeks}, (_, i) =>
    score(rows.filter(day => day.week === i + 1))
  );
  return {score: score(rows), weeks};
}

export function replay(series, fixedShare) {
  const runs = series.map(run => {
    const rows = run.rows.map(day => {
      const share = fixedShare ?? day.priorShare;
      return {...day, share, forecast: blend(day, share)};
    });
    return {label: run.label, rows, ...summarize(rows)};
  });
  return {runs, ...summarize(runs.flatMap(run => run.rows))};
}
