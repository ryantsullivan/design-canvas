# How a chart is saved

One format for the charts of sheets, slides, documents and dashboards, with one name for each setting. The code is
`engine/crates/canvas-chart-file`, and the tables here are written from it.

**This is a first draft.** It has the names, the types and an example of every chart. `canvas-chart` draws the most used
ones from it ([how](#how-it-is-drawn)), and dashboards are the first to use that. It can still change.
[What is open](#open) is at the end.

## In short

```json
{
  "kind": "column",
  "stack": "stacked",
  "value": { "max": 500, "title": "Revenue" },
  "labels": { "show": "all", "totals": true },
  "color": { "Kayaks": "chart-2" },
  "marks": {
    "best": "callout highest \"{month}: {value}\"",
    "goal": "line target"
  }
}
```

- **Only what differs from the default is saved.** A new chart has nothing but its kind.
- **It is at most two steps deep**: `sort`, `value.max`, `marks.best`. Two people who change different ones both keep
  theirs, and each has a line of its own in Git. What is deeper is one value.
- **A name is a value or a group, never both.** Some groups have an entry for each series, column or point, such as
  `color.Kayaks`. There, `*` stands for all that have none of their own.
- **`second` takes what `value` takes.** It is the axis on the other side.
- **A point is a rule or a name, never a position**: `highest`, or `at Month = 2026-04`.
- **A color is its name in the brand kit**, or `#rrggbb`.
- **What is not known is kept**, and so is what the kind does not use, for when the chart is changed back. `check` says in
  a sentence what cannot be used. Nothing else is drawn in its place.

`tests/examples.json` in the crate has an example of each of the 40 charts.

## Where each canvas keeps it

| Canvas     | Where                               | What it does not repeat there                                                                                                                                               |
| ---------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboards | `chart` of a widget's file          | The kind, the fields and what makes it that chart, which the sentence says. The order, the top and the grouping of dates are in the sentence too. The title is the widget's |
| Sheets     | The chart's file, beside its ranges | Nothing                                                                                                                                                                     |
| Slides     | The chart element, beside its rows  | Nothing                                                                                                                                                                     |
| Documents  | To be settled with them             |                                                                                                                                                                             |

**The fields are not in this format.** Which numbers a chart draws is a range in a sheet, a column of rows on a slide, and a
word in a dashboard's sentence. The format only has a name for what each field does: `category`, `value`, `series`, `size`,
`width`, `label`, `each`, `group`, `target`, `change`, `low`, `high`, `across`, `up`, `start`, `end`, `from`, `to` and `place`.

**A big number can have a `target` and a `change` beside it**, one of each. The change says how the number moved, as an amount or
as growth, such as growth from last year. It is a number of its own that the canvas works out, and the code that draws
never takes it from the other two. Where there is nothing to compare with, it is blank. Other charts have no `change`: there,
such a number is a `value` like the rest. The word `change` in `labels.say` is something else, the step from one point to the next.

**Where a sentence names the chart, its settings lie under those of the file.** "As before and after" already means
the first and the last point, with their values. So the file has `labels.show` only when somebody chose other labels, and
then also when that is the usual default. `Chart::base` gives what lies under it, and `set` takes it.

## The charts

A chart to pick is a kind, the settings that make it this one, and its fields. So 40 charts come down to 23 kinds. The first 19
are drawn by some canvas today. The number is the place among the 21 to add, most needed first.

<!-- charts -->

| New | Chart                   | Kind              | What makes it this one                     | Fields it needs                | When        |
| --- | ----------------------- | ----------------- | ------------------------------------------ | ------------------------------ | ----------- |
|     | Columns                 | `column`          |                                            | category, value                | Today       |
|     | Bars                    | `bar`             |                                            | category, value                | Today       |
|     | Stacked columns or bars | `column` or `bar` | `stack: stacked`                           | category, value, series        | Today       |
|     | Stacks to 100%          | `column` or `bar` | `stack: share`                             | category, value, series        | Today       |
|     | Line                    | `line`            |                                            | category, value                | Today       |
|     | Area                    | `area`            |                                            | category, value                | Today       |
|     | Stacked area            | `area`            | `stack: stacked`                           | category, value, series        | Today       |
|     | Columns and a line      | `combo`           |                                            | category, value                | Today       |
|     | Pie                     | `pie`             |                                            | category, value                | Today       |
|     | Doughnut                | `doughnut`        |                                            | category, value                | Today       |
|     | Waterfall               | `waterfall`       |                                            | category, value                | Today       |
|     | Funnel                  | `funnel`          |                                            | category, value                | Today       |
|     | Scatter                 | `scatter`         |                                            | across, up                     | Today       |
|     | Bubbles                 | `bubble`          |                                            | across, up, size               | Today       |
|     | Table                   | `table`           |                                            | category, value                | Today       |
|     | Cross-tab               | `cross-tab`       |                                            | category, series, value        | Today       |
|     | Heat table              | `heat-table`      |                                            | category, series, value        | Today       |
|     | Trends in cells         | `table`           | `cells.*: trend`                           | category, value                | Today       |
|     | Big number              | `number`          |                                            | value                          | Today       |
| 1   | One small chart each    | any chart         |                                            | each                           | Chart round |
| 2   | Bars with a target      | `bar` or `column` |                                            | category, value, target        | Step 1      |
| 3   | Timeline                | `timeline`        |                                            | category, start                | Slides      |
| 4   | Mekko                   | `mekko`           |                                            | category, series, value        | Slides      |
| 5   | Histogram               | `column`          |                                            | across                         | Chart round |
| 6   | Before and after        | `line`            | `category.only: ends`, `labels.show: ends` | category, value, series        | Step 1      |
| 7   | Range bars              | `bar` or `column` |                                            | category, low, high            | Chart round |
| 8   | Back to back            | `bar`             | `bars.mirror: true`                        | category, value, series        | Chart round |
| 9   | Pareto                  | `column`          | `sort: down`, `running: share`             | category, value                | Chart round |
| 10  | Area to 100%            | `area`            | `stack: share`                             | category, value, series        | Chart round |
| 11  | Dots                    | `bar` or `column` | `bars.draw: dots`                          | category, value                | Chart round |
| 12  | Stacks in groups        | `column` or `bar` | `stack: stacked`                           | category, value, series, group | Chart round |
| 13  | Treemap                 | `treemap`         |                                            | category, value                | Step 4      |
| 14  | Shaded map              | `shaded-map`      |                                            | place, value                   | Step 4      |
| 15  | Dot map                 | `dot-map`         |                                            | place                          | Step 4      |
| 16  | Box plot                | `box`             |                                            | category, value                | Step 4      |
| 17  | Breakdown               | `breakdown`       |                                            | value                          | Step 4      |
| 18  | Rank over time          | `line`            | `rank: true`                               | category, value, series        | Step 4      |
| 19  | Steps                   | `line`            | `curve.*: steps`                           | category, value                | Step 4      |
| 20  | Flow                    | `flow`            |                                            | from, to, value                | Step 4      |
| 21  | Calendar                | `heat-table`      | `table.layout: weeks`                      | category, value                | Step 4      |

<!-- /charts -->

Each entry also has the question that it answers, when it would mislead, and the words that find it.

## The settings

**Where** says how a person gets to it. _Beside_ is next to the part that was clicked, where a test keeps it to at most five
choices for every kind. The search finds all of them.

<!-- settings -->

| Name                     | On the screen             | Values                                               | Default                                                                          | Where                                   |
| ------------------------ | ------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| `kind`                   | Kind of chart             | a kind, see above                                    | nothing                                                                          | Pick or drop: empty part                |
| `stack`                  | Stacking                  | `none`, `stacked`, `share`                           | a mekko to 100%, all others side by side                                         | Beside: empty part                      |
| `sort`                   | Order                     | `data`, `down`, `up`, `name`                         | `data`                                                                           | Beside: empty part                      |
| `top.count`              | Top                       | 1 to 100, whole                                      | nothing                                                                          | Beside: empty part                      |
| `top.rest`               | The rest as one           | true or false                                        | `true`                                                                           | Beside: empty part                      |
| `top.name`               | Name of the rest          | text                                                 | `Other`                                                                          | Search: empty part                      |
| `top.least`              | Smallest part shown       | 0 to 1                                               | nothing                                                                          | Search: empty part                      |
| `each.scale`             | Scale of the small charts | `same`, `own`                                        | `same`                                                                           | Search: empty part                      |
| `each.columns`           | Small charts in a row     | 1 to 12, whole                                       | what fits                                                                        | Search: empty part                      |
| `missing`                | Missing values            | `gap`, `line`, `zero`                                | `gap`                                                                            | Search: empty part                      |
| `running`                | Running total             | `none`, `share`                                      | `none`                                                                           | Pick or drop: empty part                |
| `text.size`              | Size of the words         | 0.5 to 2                                             | the kit: size                                                                    | Search: empty part                      |
| `category.title`         | Axis title                | text                                                 | nothing                                                                          | Beside: category axis                   |
| `category.show`          | Show the axis             | true or false                                        | `true`                                                                           | Beside: category axis                   |
| `category.group`         | Group dates by            | `day`, `week`, `month`, `quarter`, `year`            | as the data has them                                                             | Beside: category axis                   |
| `category.only`          | Points shown              | `all`, `ends`                                        | `all`                                                                            | Pick or drop: category axis             |
| `category.ranges`        | Width of the ranges       | a number from 0                                      | nothing                                                                          | Drag or type: bar, line or dot          |
| `category.min`           | Left end                  | a number                                             | round numbers around the data                                                    | Beside: category axis                   |
| `category.max`           | Right end                 | a number                                             | round numbers around the data                                                    | Beside: category axis                   |
| `category.scale`         | Scale                     | `linear`, `log`                                      | `linear`                                                                         | Search: category axis                   |
| `category.spacing`       | Distance between dates    | `dates`, `even`                                      | as far apart as the dates, on lines and areas                                    | By a rule: category axis                |
| `category.reverse`       | Reversed                  | true or false                                        | `false`                                                                          | Search: category axis                   |
| `category.grid`          | Gridlines                 | true or false                                        | `false`                                                                          | Search: category axis                   |
| `category.format`        | Number format of the axis | a number format                                      | as the data has it                                                               | Search: category axis                   |
| `value.min`              | Bottom end                | a number                                             | zero for bars and areas, a round number for lines and dots                       | Beside: value axis                      |
| `value.max`              | Top end                   | a number                                             | a round number above the data                                                    | Beside: value axis                      |
| `value.break`            | Break                     | `[from, to]`                                         | nothing                                                                          | Beside: value axis                      |
| `value.title`            | Axis title                | text                                                 | nothing                                                                          | Beside: value axis                      |
| `value.show`             | Show the axis             | true or false                                        | `true`                                                                           | Beside: value axis                      |
| `value.scale`            | Scale                     | `linear`, `log`                                      | `linear`                                                                         | Search: value axis                      |
| `value.reverse`          | Reversed                  | true or false                                        | `false`                                                                          | Search: value axis                      |
| `value.step`             | Step between numbers      | a number from 0                                      | what fits, in round numbers                                                      | Search: value axis                      |
| `value.grid`             | Gridlines                 | true or false                                        | the kit: gridlines                                                               | Search: value axis                      |
| `value.format`           | Number format of the axis | a number format                                      | as the data has it                                                               | Search: value axis                      |
| `value.same`             | Same scale                | text                                                 | nothing                                                                          | Beside: several charts                  |
| `color.<series>`         | Color                     | a color                                              | the kit: palette                                                                 | Beside: bar, line or dot                |
| `highlight`              | Pick out                  | a list of points                                     | `[]`                                                                             | Beside: bar, line or dot                |
| `good.<series>`          | Good and bad colors       | `up`, `down`                                         | up for a waterfall, one color for the others                                     | Beside: bar, line or dot                |
| `as.<series>`            | Drawn as                  | `column`, `line`, `area`                             | the last series as a line, the others as columns                                 | Beside: bar, line or dot                |
| `axis.<series>`          | Its own scale             | `value`, `second`                                    | its own for a line of a combo that is far from the columns in size               | Beside: bar, line or dot                |
| `curve.<series>`         | Shape of the line         | `straight`, `smooth`, `steps`                        | `straight`                                                                       | Search: bar, line or dot                |
| `line.<series>`          | Line pattern              | `solid`, `dashed`, `dotted`                          | `solid`                                                                          | Search: bar, line or dot                |
| `markers.<series>`       | Markers                   | true or false                                        | where there are few points                                                       | Search: bar, line or dot                |
| `rank`                   | Rank over time            | true or false                                        | `false`                                                                          | Pick or drop: empty part                |
| `bars.draw`              | Bars or dots              | `bars`, `dots`                                       | `bars`                                                                           | Pick or drop: empty part                |
| `bars.mirror`            | Back to back              | true or false                                        | `false`                                                                          | Pick or drop: empty part                |
| `bars.gap`               | Gap between bars          | 0 to 500, whole                                      | the kit: gap                                                                     | Drag or type: bar, line or dot          |
| `bars.outline`           | Outline                   | true or false                                        | `false`                                                                          | Search: bar, line or dot                |
| `bars.connect`           | Connecting lines          | true or false                                        | on for a waterfall, off for stacks                                               | Search: empty part                      |
| `shade.by`               | Color by                  | `series`, `value`, `rules`                           | value for heat tables and shaded maps, series for the others                     | Search: bar, line or dot                |
| `shade.colors`           | Colors of the scale       | two or three colors                                  | the kit: no name yet                                                             | Search: bar, line or dot                |
| `shade.middle`           | Middle of the scale       | a number                                             | nothing                                                                          | Search: bar, line or dot                |
| `shade.rules`            | Color rules               | a list of names                                      | `[]`                                                                             | Search: bar, line or dot                |
| `errors`                 | Error bars                | `none`, `deviation`, `error`, `range`                | `none`                                                                           | Search: bar, line or dot                |
| `labels.show`            | Show the values           | `none`, `all`, `extremes`, `ends`, `last`            | `none`                                                                           | Beside: empty part, label               |
| `labels.say`             | What a label says         | some of `value`, `share`, `name`, `series`, `change` | `["value"]`                                                                      | Beside: label                           |
| `labels.of`              | Series with labels        | a list of names                                      | all                                                                              | Search: label                           |
| `moved.<point>`          | Moved labels              | `[right, down]`, as shares                           | nothing                                                                          | Drag or type: label                     |
| `labels.totals`          | Totals                    | true or false                                        | `false`                                                                          | Beside: empty part                      |
| `numbers.decimals`       | Decimals                  | 0 to 10, whole                                       | as many as tell the values apart                                                 | Beside: label                           |
| `numbers.unit`           | Thousands or millions     | `ones`, `thousands`, `millions`, `billions`          | as the data has it                                                               | Beside: label                           |
| `numbers.format`         | Number format             | a number format                                      | as the data has it                                                               | Search: label                           |
| `legend.place`           | Legend                    | `none`, `top`, `right`, `bottom`, `ends`             | names at the line ends, otherwise where the kit puts it, and none for one series | Drag or type: legend                    |
| `title`                  | Title                     | text                                                 | from what the chart shows                                                        | Drag or type: words                     |
| `subtitle`               | Subtitle                  | text                                                 | nothing                                                                          | Drag or type: words                     |
| `source`                 | Source                    | text                                                 | nothing                                                                          | Drag or type: words                     |
| `alt`                    | Words for a screen reader | text                                                 | the title and what stands out                                                    | Search: words                           |
| `marks.<id>: callout …`  | Callout                   | a line                                               | nothing                                                                          | Beside: bar, line or dot                |
| `marks.<id>: compare …`  | Compare                   | a line                                               | nothing                                                                          | Beside: bar, line or dot                |
| `marks.<id>: subtotal …` | Subtotal here             | a line                                               | nothing                                                                          | Beside: bar, line or dot                |
| `marks.<id>: total …`    | Is a total                | a line                                               | nothing                                                                          | Beside: bar, line or dot                |
| `marks.<id>: line …`     | Line                      | a line                                               | nothing                                                                          | Drag or type: value axis, category axis |
| `marks.<id>: band …`     | Band                      | a line                                               | nothing                                                                          | Drag or type: value axis, category axis |
| `marks.<id>: events …`   | Events                    | a line                                               | nothing                                                                          | Search: category axis                   |
| `marks.<id>: trend …`    | Trend line                | a line                                               | nothing                                                                          | Search: bar, line or dot                |
| `marks.<id>: forecast …` | Forecast                  | a line                                               | nothing                                                                          | Search: bar, line or dot                |
| `pie.start`              | Start angle               | 0 to 359, whole                                      | `0`                                                                              | Search: bar, line or dot                |
| `pie.hole`               | Size of the hole          | 10 to 90, whole                                      | room for the number in the middle                                                | Drag or type: bar, line or dot          |
| `pie.middle`             | In the middle             | `none`, `total`                                      | `none`                                                                           | Beside: empty part                      |
| `bubble.by`              | Size means                | `area`, `width`                                      | `area`                                                                           | Search: bar, line or dot                |
| `bubble.size`            | Size of the largest       | 0.1 to 3                                             | `1`                                                                              | Drag or type: bar, line or dot          |
| `bubble.key`             | Key for the sizes         | true or false                                        | `false`                                                                          | Beside: legend                          |
| `table.under`            | Table under the chart     | true or false                                        | `false`                                                                          | Search: empty part                      |
| `table.totals`           | Totals                    | `none`, `rows`, `columns`, `both`                    | `none`                                                                           | Beside: empty part                      |
| `table.layout`           | Layout                    | `rows`, `weeks`                                      | `rows`                                                                           | Pick or drop: empty part                |
| `cells.<column>`         | In the cells              | `number`, `bar`, `color`, `icon`, `trend`            | `number`                                                                         | Beside: bar, line or dot                |
| `timeline.unit`          | Days to years             | `day`, `week`, `month`, `quarter`, `year`            | what fits                                                                        | Beside: category axis                   |
| `timeline.weekends`      | Shade weekends            | true or false                                        | `false`                                                                          | Beside: category axis                   |
| `timeline.columns`       | Columns beside it         | a list of names                                      | `[]`                                                                             | Beside: empty part                      |
| `box.whiskers`           | Whiskers reach            | `usual`, `all`                                       | `usual`                                                                          | Beside: empty part                      |
| `box.points`             | Points                    | `none`, `outside`, `all`                             | `outside`                                                                        | Beside: empty part                      |
| `map.region`             | Places shown              | text                                                 | those in the data                                                                | Beside: empty part                      |
| `breakdown.next`         | Fields to open            | a list of names                                      | the one that explains most                                                       | Beside: bar, line or dot                |
| `breakdown.sort`         | Order of the branches     | `down`, `up`                                         | `down`                                                                           | Beside: empty part                      |

<!-- /settings -->

A number format is the name of one, such as `currency0`, or its code.

**Where an axis starts:** bars and areas at zero. Lines too, unless their values are close together and far from it.
A scatter follows its dots much sooner, since it is their pattern that counts: only when the least value is no more than a
third of the greatest does its axis start at zero.

**Not a setting:** starting at zero (a rule, overruled by `value.min`), the fiscal year (in the model), a running total or
a share (in the metric), and details on hover. **Left out on purpose:** the set of colors and the font (both the kit's), a
slider for zooming, and backgrounds, borders and shadows.

## Marks

What stands on top of a chart, one readable line each, under an id that never changes.

| Line                                                            | What it is                                                              |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `callout <point> "words"`                                       | A note on a point. The words can hold live values, such as `{month}`    |
| `line <level> on <axis> "words"`                                | A line at a number, `target`, `average`, `weighted average` or `median` |
| `band <end> to <end> on <axis> "words"`                         | A shaded part, between two numbers or two names                         |
| `events "table"`                                                | Dates with names, from a table                                          |
| `subtotal after <point> "words"`                                | A bar that is not in the data, on a waterfall                           |
| `total <point>`                                                 | A value that is a level and not a step, on a waterfall                  |
| `compare <point> to <point> as percent\|amount\|yearly "words"` | An arrow for the difference or the growth                               |
| `trend of <series>`                                             | A trend line                                                            |
| `forecast next <n> of <series>`                                 | Later than the rest                                                     |

- **A point** is `highest`, `lowest`, `first`, `last`, `first below target`, `biggest rise`, `biggest drop`, or
  `at Month = 2026-04`. With two fields it is `at Month = 2026-04, Shop = "Old Mill"`. Where there is only one it can be
  `at Q4`. `of Revenue` after it says which series.
- `on <axis>` is `category`, `value` or `second`. It, the words, `as` and `of` can be left out.
- A name of more than one word is in quotes. In a band, a year that is a name is too: `band "2025" to "2026"`.
- At most five callouts on a chart, and three arrows.

### What an arrow says

- **Percent by itself,** or the difference where a percentage would mislead: for a rate, in points, and from zero or a loss.
  `as` sets it. Its own words stand before the number, or around it with `{change}`.
- **`as yearly` is the growth for each year** between the two, and needs a year or more between them. The canvas gives the day
  that each category begins, in `day`.
- **`last` passes over a period that is not over.** An arrow to such a period by its name says "so far".
- **Of a stack it goes from top to top,** unless `of` names a series.
- **One that can't be drawn is left out,** and its settings say why. It comes back with its points.

### How callouts follow the data

The code is `engine/crates/canvas-chart-callouts`. It finds the points, fills in the words and gives each callout its place.
It draws nothing, and no canvas uses it yet. A canvas gives it what the chart shows now, so a filter needs nothing else.

| When this happens             | The callout does this                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A filter changes              | A rule looks again at what is showing                                                                       |
| Its point is not on the chart | It hides, with a sentence that says why, and comes back with the point                                      |
| Months become quarters        | A rule is worked out again, and `{month}` then says the quarter. A callout on a month hides                 |
| Two points tie                | It marks the first and adds how many more there are                                                         |
| Something is in the way       | It tries the other places around its point, then further off with a short line, then its number, then a dot |
| The chart is small            | It says only its number. All of its words open from it                                                      |
| Two callouts say the same     | One of them is shown                                                                                        |

- **Live values:** `{name}`, `{series}`, `{value}`, `{share}`, `{change}`, `{growth}`, `{target}`, `{gap}`, and each field of
  the chart by its name, such as `{month}`. Without words, a callout says its point and its number.
- **Rises and drops are steps between neighbours in time**, whatever the order on the chart. A month that is missing leaves
  no step. Between shops there is none.
- **On a waterfall** the steps are the bars, and highest and lowest go by the level that a bar ends at. `{change}` is
  the step and `{value}` the level.
- **On a chart to 100%** a rule goes by the share, since that is what is seen.
- **An error hides a rule that depends on it.** Nobody knows the highest of values when one of them is not known.
- **A period that is not over** is never the lowest, the biggest drop or the first below target, if the canvas says that
  the number adds up over time. Otherwise each new month would be all three.
- **The rest as one bar** is never picked by a rule.
- **What gives way first:** first, last, lowest, highest, first below target, the biggest step, and at the end a note on a
  named point.

## How it is drawn

`engine/crates/canvas-chart` makes an SVG from a kind, the settings, the numbers and the look of the page. The same code
runs in the engine and, as `canvas-chart-wasm`, in a page and in an exported file. `src/charts/` loads it there:

```ts
import { ChartView, createCharts } from '@canvas/design/charts';
import '@canvas/design/charts.css';

const charts = await createCharts(module);
<ChartView draw={(look, ...size) => charts.draw(asked, look, ...size)!} />;
```

`ChartView` adds the legend, the words beside the pointer or the arrow keys, picking, and the values as a table.
`trend` draws the small line under a number, and `rules` and `lines` say what each rule of a callout or a line would say now.

**Drawn now:** columns, bars, lines, areas (each also stacked, and to 100%), a combo, pie, doughnut, waterfall with
subtotals, funnel, scatter and bubbles; targets; the first and last point alone; callouts, lines, arrows (`compare`) and highlights; the
order; labels, totals and names at the ends of lines; dots, bars back to back, range bars (`lows` of a series), a running
share, lines that bend or go in steps, and bars in groups (`group` and `own` of a category), stacked or not, and
histograms: columns with the numbers between them, from `edges` of a category. `is_drawn_yet` answers for a kind with its settings. What is not
drawn answers `null`, so a canvas can say so. A single setting that is not drawn is a sentence in `notes`. A table, a
cross-tab, a heat table and a big number are HTML, so the canvas draws those.

**One small chart for each** value of a field is `SmallCharts` in a page: the same chart again and again, with one scale, one
legend and one row of numbers for each row of charts. Each drawing says in `spans` what its values reach. Handed back to `draw`
for all of them together, they have one scale. `each.scale` and `each.columns` are offered when `data.eachField` is there.

**One scale for several charts** of a page, of any kind and size: charts with the same name under `value.same` have it. `scale` of
a drawing says where its axis would end by itself, whatever the size. `sharedScales` joins those of all, and the canvas hands
the result to `draw`. An end that one of them sets is that of all. Only charts whose numbers have one unit share a scale, and
none to 100%. `ChartPopover` has the switch when several charts are selected, and on one that shares its scale. The canvas gives it
the names that are taken, in `scales`, and writes `value.min` and `value.max` into all that share.

**What it is given** is in the types of `src/charts/index.ts`. The canvas has filtered, grouped and written out its
values already:

- `name` is what the settings call a category or a series, and `text` is what a person reads.
- `order` is the place in time, one more for each month or whatever the categories are. Without it, no rule goes by "the last"
  or "the biggest drop".
- `rest`, `partial` and `total` mark all others after a top five, a period that is not over, and the last bar of a
  waterfall. A total comes from the canvas. The chart never adds one up, since not every number can be added.
- A value is a number, `null` for a blank, or `{ "error": … }` for one that is not known. That one leaves a gap and a note.
- `top` is for the canvas to apply, for the same reason: the rest of an average is not the sum of the others.

### How a person changes it

A click on a part of a chart shows its few settings beside it, and the command menu finds all the others. `ChartPopover`
and `searchFor` are the same in every canvas, and the list of settings comes from the chart code, so a canvas names none
of them.

```tsx
<ChartView hasParts={isSelected} onPart={setPointed} {...} />;
{pointed && (
  <ChartPopover charts={charts} all={[{ asked, own }]} pointed={pointed} onChange={write} onSearch={openCommands} onClose={close} />
)}
<CommandMenu more={searchFor(charts.settings(asked.kind), asked, own, openOne, write)} />;
```

- **`asked`** is what the chart is drawn from, and **`own`** what its file says, with dots: `{ "value.max": 500 }`.
  `onChange` gives the same keys back, one set for each chart. `undefined` puts a setting back to what it is by itself.
- **A part** is an axis, the values on the marks, the legend, the words above and below, a mark, or the chart around them.
  `parts` of a drawing says where they are. `partAt` finds the one under the pointer, also for a right-click.
- **At most five choices stand beside a part**, and a test holds that for every kind. What a rule decides well is only in
  the search. Several charts that are selected change together, and show what all of them have.
- **Only what does something is offered.** A test draws every kind with each setting and each choice, and fails when the
  picture stays the same.
- **Lines and callouts** are added under "Line or callout", with what each would say now, and get words of their own there.
  `pointActions` gives the entries for the menu of a mark: a callout, and a subtotal or a total in a waterfall.
  `compareWith` adds "Compare with", for an arrow from another point to the one that was clicked.
- **A canvas leaves out what it has another place for** with `leave`, such as the order of a chart that a sentence describes.
- **Where a click on a mark does something else**, as in a dashboard, its settings are in its right-click menu.

### After a change to the drawing

What only these settings need is mostly in files of its own: `file.rs`, `wire.rs`, `callouts.rs`, `funnel.rs` and
`plot/extras.rs`. A chart without them has to look as it did. Write the page of
`cargo run -p canvas-chart --example gallery` before and after a change, and compare them.

## Files from before

They are converted when they are opened. The kinds are in `src/old.rs`, and these are the settings:

| Now                                 | Sheets                                | Slides               | Documents            |
| ----------------------------------- | ------------------------------------- | -------------------- | -------------------- |
| `stack`                             | part of the kind                      | part of the kind     | part of the kind     |
| `title`                             | `title`                               | `exhibit`            | `title`              |
| `subtitle`, `source`, `alt`         | the same                              | `source`             | `subtitle`           |
| `category.*`, `value.*`, `second.*` | `axes.category`, `value`, `secondary` |                      |                      |
| `value.show: false`                 | `hidden`                              |                      |                      |
| `legend.place`                      | `legend`                              |                      |                      |
| `labels.show`, `labels.of`          | `labels` of a series                  | `labels`             |                      |
| `highlight`                         | `highlight`, by position              | `highlight`, by name | `highlight`, by name |
| `color.<series>`                    | `color`, and `slices` by position     |                      |                      |
| `as.<series>`, `good.<series>`      | `as`, `good`                          |                      |                      |
| `axis.<series>`                     | `axis`                                | `secondScale`        |                      |
| `numbers.format`, `second.format`   |                                       | `units`, `lineUnits` |                      |
| `sort`                              |                                       | `sort`               |                      |
| `marks`: `total`                    | `totals`, as cells                    |                      |                      |
| `marks`: `line`                     |                                       | `targets`            | `lines`              |
| `marks`: `compare`                  |                                       | `growth`             |                      |
| `marks`: `band`, `callout`          |                                       |                      | `zones`, `notes`     |

- **Sheets save positions**, so opening an old file turns each into the name that the row has at that moment.
- **Documents call columns `bar`** and choose columns or bars by the length of the names, or by `orientation`. The
  conversion has to make the same choice once, and save it.
- **The code that draws keeps its own names until it has moved here.** A sheet's `column-stacked` is then `column` with
  `stack: stacked`.

## What the brand kit decides

The kit gets one place for how charts look, which the add-on of a canvas can override.
It starts from `charts` in the sheet add-on, and is optional, so that kits from before still work. These defaults come from
there:

<!-- kit -->

| Name           | On the screen       | In the sheet add-on today |
| -------------- | ------------------- | ------------------------- |
| `text.size`    | Size of the words   | size                      |
| `value.grid`   | Gridlines           | gridlines                 |
| `color`        | Color               | palette                   |
| `bars.gap`     | Gap between bars    | gap                       |
| `shade.colors` | Colors of the scale | no name yet               |

<!-- /kit -->

Kits also decide what is no setting of a chart: the font, the color of a picked point and of the others, the colors of
good and bad, the thickness of lines, the color of the axis, the usual place of the legend, and how many series are too many.

So a chart file never repeats what the kit says, and a chart changes with its kit. Still to be written, with
[KITS.md](KITS.md): the names in the shared place, the colors of a scale, which the sheet add-on has no name for, and what
a kit without charts falls back to.

## Slides and Office files

Slides share this format, and their charts also have to match the ones that Office draws by itself. That asks this of it:

- **Values that Office can hold.** The gap between bars is 0 to 500 percent of a bar, a hole 10 to 90, the largest
  bubble up to three times the usual, and a moved label is a share of the chart, as they are there.
- **Every setting says what becomes of it there**, so an export can say what can still be changed:

<!-- office -->

| In the file                                         | Settings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The chart there has the same setting                | `kind`, `stack`, `missing`, `text.size`, `category.title`, `category.show`, `category.min`, `category.max`, `category.scale`, `category.spacing`, `category.reverse`, `category.grid`, `category.format`, `value.min`, `value.max`, `value.title`, `value.show`, `value.scale`, `value.reverse`, `value.step`, `value.grid`, `value.format`, `color`, `as`, `axis`, `curve`, `line`, `markers`, `bars.draw`, `bars.gap`, `bars.outline`, `bars.connect`, `errors`, `labels.show`, `labels.say`, `labels.of`, `moved`, `numbers.decimals`, `numbers.unit`, `numbers.format`, `legend.place`, `title`, `alt`, `marks total`, `marks trend`, `pie.start`, `pie.hole`, `bubble.by`, `bubble.size`, `table.under` |
| Worked out in its rows, labels, colors or axis ends | `sort`, `top.count`, `top.rest`, `top.name`, `top.least`, `each.scale`, `running`, `category.group`, `category.only`, `category.ranges`, `value.same`, `highlight`, `good`, `rank`, `bars.mirror`, `shade.by`, `shade.colors`, `shade.middle`, `shade.rules`, `labels.totals`, `marks subtotal`, `marks forecast`, `table.totals`, `box.whiskers`                                                                                                                                                                                                                                                                                                                                                            |
| Drawn on top, and grouped with the chart            | `value.break`, `subtitle`, `source`, `marks callout`, `marks compare`, `marks line`, `marks band`, `marks events`, `pie.middle`, `bubble.key`, `box.points`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Part of a chart drawn as shapes, or of a table      | `table.layout`, `cells`, `timeline.unit`, `timeline.weekends`, `timeline.columns`, `map.region`, `breakdown.next`, `breakdown.sort`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Nothing                                             | `each.columns`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

<!-- /office -->

- **Some values of a setting go further than Office does.** A line in steps is worked out in the rows, and names at the
  line ends become labels.
- **What a rule decides is written out.** Office has rules of its own for the ends of an axis and the place of a label. So
  the code that draws has to give back what it chose: the plot's box, the scale of each axis, and where each label and the
  legend went, with the size of the words. None of that is saved in the chart file.
- **Marks are found first, and drawn at places.** In the file they stay where they are when somebody edits the numbers there.
- **Twelve kinds become a chart that can be changed:** columns, bars, lines, areas, combos, pies, doughnuts, scatters,
  bubbles, box plots, and waterfalls and funnels, which are made of stacks. The other eleven are shapes, a table or text.

None of the new kinds has been tried in Office.

## Open

### Chosen here, and easy to change

- **Connecting lines are in the search.** On the empty part they would be a sixth choice. One small
  chart for each is a field to drop, for the same reason.
- **Error bars take a word** and not yet a number or a column.
- **The settings of the timeline** are only sketched. They are for slides to settle, and so are linked bars, milestones and
  brackets.

### Not settled

- **The words of a color rule** (`shade.rules`) are free text for now. Sheets have rules for cells already, and one way of
  writing them should serve both.
- **A renamed series** loses its color, since the color is saved by the name. The canvas that renames it has to change both.
- **A shaded gap between two lines** has no name yet. Documents have it.
- **A new kind stops a sheet's Excel export from compiling**, on purpose. The eight new ones are only names here, so nothing
  stops yet.
