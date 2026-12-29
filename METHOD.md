# Evaluation protocol

## Question

At the end of a course week, how many clicks will the course record on each of the next seven days? A run means one module and one presentation, such as FFF in 2013B. The model sees past click totals for that run only.

## Input and provenance

Weektrace reads two files inside the original [UCI archive](https://archive.ics.uci.edu/static/public/349/open+university+learning+analytics+dataset.zip). It gets course lengths from `courses.csv` and streams `studentVle.csv`. It sums `sum_click` over each module, presentation and relative day. Student and site identifiers do not enter the aggregate.

Day zero is the start. For a listed duration of 268 days, Weektrace keeps days 0 through 267. Each in-range day with no observations receives a zero. An unrecorded day could reflect a logging gap, so this assumption matters.

To reproduce the 5,622 daily rows, download the ZIP separately and run the commands below. The importer checks the file before reading its contents.

```sh
python -m weektrace prepare /path/to/oulad.zip --out build/daily.csv
cmp build/daily.csv data/daily.csv
```

| File | SHA-256 |
| --- | --- |
| Original ZIP | `f2ed1902616c1fe8d2824d872c0b7d2d72be435bf0124d077044fe4be2c6d3e4` |
| Daily CSV | `15669ba6007792b2511d3d56e80fa7e9e2451a68febf66f68abc24b6f361dbd7` |

The [dataset and attribution](README.md#data-credit) cover the aggregate as well as the source records.

## Rolling cutoffs

1. Group the series by course run. Align complete seven-day weeks to day zero and omit trailing partial weeks.
2. Reserve the last six complete weeks. Each baseline and the ridge model receive the same history and forecast the same seven days.
3. At each weekly cutoff, build every training example from a target week and the four weeks immediately before it. The target week must end before the cutoff.
4. Train a fresh model on the available examples. Issue all seven predictions before attaching the observed counts.
5. Advance one week. The previous target week is now observed and can enter training. Stop after six weekly cutoffs.

For AAA 2013J the first forecast uses days 0 through 223 and predicts days 224 through 230. The next forecast can use observations through day 230. The last forecast ends on day 265. Days 266 and 267 form a partial week.

The exploratory `previous` window ends immediately before the primary window starts. Both use the same fixed model. The earlier target days enter the later model's history, so this second view cannot serve as independent replication.

## Model and controls

**Repeat** copies each day's count from seven days earlier. **Mean** predicts the previous week's daily average for every day.

**Ridge** fits one linear regression per course run and cutoff. The seven offsets share coefficients. Each example uses the following inputs.

- The counts at the same offset one, two, three and four weeks earlier.
- Mean clicks over the 3, 7 and 28 days before the forecast week.
- Seven indicators for position within that week.

Apply `log1p` to the count features and target. Center and scale each feature with its training mean and population standard deviation. Set scales below `1e-12` to one. The intercept is unpenalized. Minimize mean squared error on the log scale plus 0.1 times the sum of squared coefficients. Reverse the transform with `expm1`, clip predictions below zero and round to whole clicks. The mean control also rounds to whole clicks.

The feature set, penalty and primary comparison were fixed before scoring. There is no hyperparameter search. No future clicks, grades, dates of assessments or other course runs enter a forecast.

## Metrics and failure cases

Mean absolute error (MAE) pools absolute prediction errors across course days and divides by the number of observations. Weighted absolute percentage error (WAPE) divides the same sum by the total observed clicks. The JSON stores WAPE as a fraction and uses `null` when the total is zero. Individual days with zero counts still contribute to both numerators.

| Week in the primary window | Ridge MAE | Repeat MAE | Mean MAE |
| ---: | ---: | ---: | ---: |
| 1 | 1,442.50 | 1,439.20 | 1,443.92 |
| 2 | 2,922.13 | 2,795.31 | 2,998.42 |
| 3 | 4,682.89 | 5,966.38 | 5,563.40 |
| 4 | 4,488.31 | 5,564.60 | 5,531.84 |
| 5 | 3,342.45 | 4,200.12 | 3,731.82 |
| 6 | 3,263.90 | 2,166.69 | 2,166.97 |

The final week had only 68,635 recorded clicks across all runs, down from 399,984 in the preceding week. Ridge predicted 569,425. Its final-week WAPE exceeded 700%. The report opens on the run with the largest MAE disadvantage for ridge against repeat. You can inspect the daily values behind that miss.

High-volume courses can contribute large errors to pooled MAE. Course runs share modules, adjacent days are correlated and all observations come from one university. The results describe these historical windows. They cannot establish the accuracy of a deployment, individual engagement, learning gains or infrastructure load.

## Mixing forecasts in the lab

The [interactive lab](https://fuarthur.github.io/weektrace/) combines the saved ridge and weekly repeat forecasts. For a ridge share of `p` percent, calculate `(p × ridge + (100 − p) × repeat) / 100` and round to the nearest whole click, with halves rounded up.

- **Set a mix** uses one share for all runs and weeks. Changing the slider after seeing the outcomes is an exploratory comparison.
- **Use past weeks** chooses a share separately for every run and cutoff. For each of the 21 shares from 0% to 100% in steps of 5 percentage points, score the rounded forecasts on the preceding 28 days. Use the share with the smallest sum of absolute errors for all seven days of the next week. Break ties in favor of the smaller ridge share.

The first choice uses the last four weeks of the preceding backtest. Each weekly step drops the oldest week and adds the most recently completed week. The forecasts scored in that history were each made at their own cutoff. The current week's observed clicks first enter the next decision.

| Strategy | MAE over 924 days | Final week MAE (154 observations) | Runs beating repeat |
| --- | ---: | ---: | ---: |
| Repeat | 3,688.72 | 2,166.69 | 0 |
| Fixed 50% ridge | 3,490.05 | 2,706.81 | 17 |
| Fixed 100% ridge | 3,357.03 | 3,263.90 | 16 |
| Use past weeks | 3,607.72 | 3,343.32 | 17 |

A win means lower MAE across one run's 42 days. A small win counts just as much as a large one. The rolling mix wins on one more run than ridge but makes larger errors overall. For FFF 2013B it chooses 0% ridge in week 5 and 100% in week 6, just when repeating the previous week's low counts would have worked better.

The sensitivity check removes one run from both pooled scores. It leaves the forecasts, export and full-sample results unchanged. These experiments were added after inspecting the primary results and use the same test days. A new evaluation would need fresh observations.
