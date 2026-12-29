# Weektrace

[Open the forecasting lab](https://fuarthur.github.io/weektrace/) · [Evaluation protocol](METHOD.md)

Can a trained model beat a forecast that just repeats last week? Try it on 22 Open University course runs. Weektrace replays 924 days of course traffic and shows where each forecast went wrong.

![Weektrace compares a ridge forecast with daily clicks on a course whose traffic drops sharply after week four.](docs/lab.png)

Start on **FFF 2013B**, day 233. Ridge predicted 44,161 clicks. The course recorded 821.

1. Choose **Half each** to mix ridge with last week's count. The forecast falls to 22,711. Choose **Repeat** to bring it down to 1,261.
2. Try **Use past weeks**. Inspect weeks 5 and 6 to see how a rule that chooses a mix from recent results can still miss a sudden change.
3. Compare the whole sample with the final week. Select a row in the weekly results to inspect another course, or leave one run out of the overall comparison to check its influence.

**Export CSV** saves the selected strategy for all 924 days, including the weight, both forecasts and the errors. Changing the view or leaving one run out of the sensitivity check keeps this file complete. The lab runs in your browser and saves no settings.

<details>
<summary>Preview the offline report</summary>

![Weektrace displays the errors of three methods and lets a reader inspect each course week and day.](docs/preview.png)

</details>

## Run the backtest

Use Python 3.12 in the repository root. The aggregate data ship with the code.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m weektrace backtest
```

Open `build/report.html` in a browser. No server or network connection is needed. Try **FFF 2013B**, then select **Week 6**. On course day 233 the model forecast 44,161 clicks. The count was 821. Repeating last week gave 1,261.

Select another course run to see where the result reverses. Move the slider with the arrow keys to inspect a day. **Export CSV** saves the paired forecasts for all runs, regardless of the visible selection.

## Build the interactive lab

After the Python setup above, run the following from the repository root.

```sh
python -m weektrace demo
python -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Visit [localhost](http://127.0.0.1:8000/) or open `dist/index.html` directly. Host the four files in `dist/` together to keep **Report**, `predictions.csv` and `summary.json` alongside the lab. The build uses only the bundled aggregate. Python fits the models offline. Your browser computes the mixes and scores without a backend.

## What held up

The primary backtest covers the final six complete weeks of 22 Open University course runs. All three methods make seven daily predictions at each of 132 weekly cutoffs. The table scores the same 924 course days for each method.

| Method | Mean absolute error, clicks per day | WAPE |
| --- | ---: | ---: |
| Ridge regression | 3,357.03 | 72.15% |
| Repeat the previous week | 3,688.72 | 79.28% |
| Use the previous week's daily mean | 3,572.73 | 76.78% |

Ridge had lower mean absolute error than weekly repeat on 16 of 22 runs. That comparison hides an important failure. In the final week alone, ridge missed by 3,263.90 clicks per day on average, versus 2,166.69 for repeat. Traffic fell sharply late in the courses. Neither rule nor model had access to the course calendar.

A separate check replays the **preceding** six weeks with the same settings.

```sh
python -m weektrace backtest --window previous
```

Open `build/previous/report.html`. Ridge beat weekly repeat on 19 runs. Their mean absolute errors were 1,373.99 and 1,648.12 clicks respectively. This check was added after the primary run. Its observations also contribute to later training histories. Keep the results separate.

See [the evaluation protocol](METHOD.md) for the split, features, error definitions and limitations.

## Try your own daily totals

Provide a CSV with the header below. Use one row per day in each course run, starting at day zero. The following excerpt shows the format.

```csv
module,presentation,day,clicks
BIO,Spring,0,1260
BIO,Spring,1,1043
BIO,Spring,2,831
```

Each identifier must start with a letter or digit. Use at most 32 ASCII letters, digits, underscores or hyphens. Counts must be nonnegative integers with at most 12 digits. Missing days, duplicates and out-of-order days fail the command. Use zero only when it describes your observations.

```sh
python -m weektrace forecast my-course.csv > next-week.csv
python -m weektrace backtest --data my-course.csv --out build/my-course
```

- `forecast` needs at least 35 days per run. It uses complete weeks counted backward from the last observation. Future rows have a blank `actual` field.
- `backtest` needs at least 77 days per run, or 119 days for `--window previous`. It aligns weeks to day zero and drops the final partial week.
- The output directory receives `predictions.csv`, `summary.json` and `report.html`. A repeat run replaces those files. The CSV records the first forecast day as `origin`, the target `day`, the observed count and all three forecasts.
- Reports contain the supplied course labels and daily test counts. Use aggregate data without personal identifiers.

## Verify

```sh
python -m unittest discover -s tests -v
```

The suite checks the source aggregation, chronology, controls, metrics, error handling and repeatability. It compares each test forecast with a new forecast that can only read the history at its cutoff.

For the browser checks, use Node.js 24 and npm.

```sh
python -m weektrace backtest
python -m weektrace demo
npm ci --ignore-scripts
npx playwright install chromium --only-shell
npm test
npm run test:demo
```

To use an installed Chrome or Chromium binary instead, set `CHROMIUM_PATH` to its executable and skip the browser installation. The report tests run offline at three viewport widths. The lab tests check that a week's observed clicks cannot affect its own weight, then serve the site under `/weektrace/` at four viewport widths. They cover keyboard and touch navigation, accessibility, separate visitors, reset and CSV downloads.

## Data credit

[Jakub Kuzilek, Martin Hlosta and Zdenek Zdrahal, Open University Learning Analytics dataset, UCI Machine Learning Repository, 2015](https://archive.ics.uci.edu/dataset/349/open+university+learning+analytics+dataset). [DOI 10.24432/C5KK69](https://doi.org/10.24432/C5KK69). The data and the derived [daily totals](data/daily.csv) use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Weektrace sums clicks within each course run and day, limits days to the course duration, fills missing days with zero and omits student and resource identifiers.

## Publish the demo

Run the **Publish Weektrace demo** workflow on a tested `main` commit. The build publishes only the static files in `dist/` and the link preview image. A push runs the checks without replacing the live site.
