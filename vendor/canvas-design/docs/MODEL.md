# The model file

A project has one model in a file such as `shop.model`: its tables, the links between them, the metrics, the calendar,
the levels, the events, the queries, the checks, what was verified and what somebody suggested. Sheets, dashboards and
workflows all read and change this file, so that a number means the same in each of them.

`engine/crates/canvas-model` reads and writes it, and is the only code that does. The language of the metrics is in
[METRICS.md](METRICS.md). `src/model/index.ts` has the types of what a page gets.

```model
model 1

# The shops' own workbook. Ask Dana before changing what is in here.
query weekly_orders "Orders by week, without the cancelled ones"
  SELECT date_trunc('week', day) AS week, shop, count(*) AS orders
  FROM orders
  WHERE NOT cancelled
  GROUP BY 1, 2

table Sales from shops.sheet!Sales date:Date
table Shops from shops.sheet!Shops
table Targets from data/targets.csv
table Orders from query weekly_orders
link Sales[Shop] -> Shops[Shop]

calendar year:Feb week:Sunday
season "Holiday" 2026-11-20 to 2026-12-31
level Shops[Region] > Shops[Shop] "Places"
event "New window display" 2026-04-10 to 2026-04-20 in "Shop events"
events "Promotions" Promotions[What] Promotions[From] to Promotions[To]

# Without returns.
revenue = SUM(Sales[Revenue]) "Revenue" currency good:up
verified revenue by "Dana" on 2026-12-30 as b7933bf4d26130e8

check revenue = 1082292 WHERE Calendar[Year] = 2026
```

## The lines

| Line                                                                                                                           | What it says                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `model 1`                                                                                                                      | The version, on the first line. Without it the file counts as version 1                        |
| `table` `column` `link` `calendar` `season` `stages` `currency` `input` `check`, `Table[Field] = formula` and `name = formula` | As in [METRICS.md](METRICS.md)                                                                 |
| `level Shops[Region] > Shops[Shop] "Places"`                                                                                   | What a bar opens into, from broad to fine. Dates need no line: year, quarter, month, week, day |
| `event "Name" 2026-04-10 to 2026-04-20 in "Set"`                                                                               | Something to show on a chart of time. The last day is included, and the set can be left out    |
| `events "Set" T[What] T[From] to T[To]`                                                                                        | The same, kept in a table                                                                      |
| `scenario "Bold" price_rise 0.1, shops 14`                                                                                     | Values for some inputs, under a name. The other inputs are at their start                      |
| `query name "note"` and `command name "note"`                                                                                  | Its text is on the indented lines below                                                        |
| `verified name by "Person" on 2026-12-30 as …`                                                                                 | Somebody looked at this metric and says that it is right                                       |
| `suggestion id by claude at 2026-12-30T09:05:00Z batch:b "Why"`                                                                | A change that waits for a yes. See below                                                       |
| `# …`                                                                                                                          | A comment                                                                                      |

A table is `from` a sheet (`shops.sheet!Sales`), a data file (`data/targets.csv`), a query (`query weekly_orders`), a
command (`command latest_stock`) or a step of a flow (`flows/weekly.flow!clean_orders`). A path starts at the folder of the model and cannot leave the project.
`Source::read` takes these apart, and `Source::path_in` finds the file.

A word with `=` behind it is always a metric, so one can be called `level` or `event`.

## The rules

- **Only the lines that change are written.** Comments, spaces and the order stay as they are, so a person can edit the
  file by hand and its history in Git reads well.
- **A line that cannot be read stays in the file and is reported.** A broken metric, input, field or check is left out. A broken
  or repeated table, column, link, calendar, season, stages or currency, or the marks of a Git conflict, could change every number, so then there
  are none, and `metrics` says why. The same goes for a file of a newer version, which is not written to either.
- **All edits that are sent together are made, or none.** What comes back is which metrics can have another number now
  (`moved`) and what is wrong that was not before (`problems`).
- **Another name goes everywhere.** `rename` takes a metric, an input, a table or a field along in every formula, link, level,
  check, scenario and suggestion. An input is renamed as a `metric`, since a formula names both alike and they cannot share a name.
- **Two canvases can write at the same moment.** With the feature `disk`, `disk::change` reads the file, changes it and
  puts it in place while no other canvas does.

## Verified

The mark stands for exact words: those of the metric and of everything it is made of, from other metrics and worked out fields to the links,
what a column holds, the calendar, the stages and the currency. Of an input, only its start counts. When any of them changes, the mark goes. A new name for the same thing keeps it. Only the edit `verify`
sets it, never a suggestion, and a canvas may only send it for a person who pressed the button.

A mark is a note between people who share a project, and no signature: whoever can write the file can write a mark.

## Suggestions

```model
suggestion returns by claude at 2026-12-30T09:05:00Z "Returns were counted as sales."
  - revenue = SUM(Sales[Revenue])
  + revenue = SUM(Sales[Revenue]) - SUM(Sales[Returns])

  + returns = SUM(Sales[Returns])
```

A suggestion is in the model file and nowhere else, so every canvas shows the same one, and an answer in one is an answer
in all. `suggest` takes the edits that would be made and keeps them as lines before and after. `settle` accepts or
rejects all of it or some of its changes. A change whose line was edited since is `stale` and can only be
rejected, so nobody's work is overwritten. `ModelFile::with` gives the model as it would be, for a number before and after.

## Commands

A command runs on the person's machine, and this file can come from somebody else, with a clone or a pull. So **the
file never says that a command may run**. That is kept on the machine of the person who allowed it, for the exact text of
the command, and asked again when the text changes. This crate runs nothing.

## Results of flows and queries

One SQL statement is a query and lives in the model. Several steps are a flow, a folder of its own with the ending `.flow`,
and what a step gave comes into the model as one more table:

```model
table Orders from flows/weekly.flow!clean_orders date:Placed
table Weekly from query weekly_orders
```

After the `!` stands the name of the step in `flow.sql`, not its title. It has to be there. Only a step that is marked `@result` keeps
a result. This crate runs no flow and no query, and a page doesn't either: both read the result that is there. To the model it is
a file like any other, so another result does not take a verified mark away, just as new rows in a data file don't.

`Source::result_in` says where a result is, and `disk::result` reads its note:

| Result of                                   | Rows, with the note beside them as `.json`                     | In Git                                                   |
| ------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------- |
| `flows/weekly.flow!clean_orders`            | `flows/weekly.flow/results/clean-orders.parquet`               | As the flow has it                                       |
| `query weekly_orders`, in `shop/shop.model` | `.canvas-engine/results/shop/shop.model/weekly-orders.parquet` | Never: after a clone it isn't there until the query runs |

The name of the file is that of the step or query in small letters, with `-` between its words. Two names that differ in capitals
or signs only would share a file, and Windows takes no file called `con` or `nul`. Whoever writes results refuses such names.

A result counts only with its note. Whoever writes one puts the rows in place first and the note last, each by
replacing the file whole. A step that fails writes neither, so the last good result stays, with its age.

**Without a result there is no number.** A page says so plainly, and never shows a 0 or an empty table in its place. A missing file
has several reasons: the flow has not run, the step is not marked `@result`, or it is no longer in the flow. A page that has not looked
into the flow names what to check, and does not claim that the flow has not run.

### The note beside a result

```json
{
  "format": "table-result.v1",
  "id": "5b0c7e1a",
  "columns": [
    { "name": "Placed", "kind": "date", "type": "DATE" },
    { "name": "Amount", "kind": "decimal", "type": "DECIMAL(12,2)" }
  ],
  "rows": 1200,
  "made": "2026-12-30T09:05:00Z",
  "from": [{ "name": "data/orders.csv", "fingerprint": "sha256:9f2c41d0" }],
  "by": [{ "name": "clean_orders", "text": "SELECT * FROM orders WHERE NOT cancelled" }],
  "checks": "passed"
}
```

| Part      | What it says                                                                                                         |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`      | Another one for each result, and the same as in the metadata of the Parquet file, under the key `result`             |
| `columns` | Their names and kinds: `whole`, `decimal`, `number`, `text`, `bool`, `date`, `datetime`, `other`. Money is `decimal` |
| `rows`    | How many there are                                                                                                   |
| `made`    | When                                                                                                                 |
| `from`    | What it was made from, each with a `fingerprint` of what it held                                                     |
| `by`      | The exact texts that made it, in their order                                                                         |
| `checks`  | `passed` or `failed`                                                                                                 |

- **The `id` closes a gap.** New rows stand beside the old note for a moment. `ResultNote::is_of` compares the note with what the file
  says (`canvas_source::parquet_says`). When they differ, also because only one of them has an `id`, read both again. A result with no
  `id` in either is read as it is.
- **A kind that is not in the list is `other`.** The note stays readable and keeps the word. A page shows such a column as text,
  so nothing adds it up. Whoever writes the rows puts such values there as text
  already, or a time of day comes out as `0.375`. A column that no cell can hold, such as a list, is left out, and the page says which.
  A writer can add the type of its own database as `type`.
- **A fingerprint only says that something changed.** It is any text, and is only compared: another one means that an input has
  changed. The same ones don't mean that the result is up to date, since a step, a setting or the files that match a pattern may be
  others. So a page may say “an input has changed”, and never “up to date”. Whether a result is ready, old or gone is known to whoever
  runs it, who can add `settings` to the note for that.
- `id`, `checks` and `fingerprint` can be left out. Without `checks` there were none. The note of a flow never says `failed`.
  A page says so when another one does.
- Other parts can be added, and code that doesn't know them keeps them.

`ResultNote` in `canvas-model` reads and writes it.

### Still open

- A step gets another name while a table of a model reads it. Both lines have to change together, and undo has to take both back.
  Until then the table says that it has no data.
- A query that reads tables from a sheet or a command needs a way to get their rows.

## The open standard

`standard::import` reads a file of Apache Ossie (version 0.3 in development, as it was in December 2026), and
`ModelFile::export` writes one. Both return notes for the person, on whatever did not come along.
`cargo run -p canvas-model --example standard -- import shop.yaml` shows what comes out.

|                                                                                 | In the standard                                                               |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Tables, links                                                                   | Datasets and relationships. The text of a query becomes the source            |
| Metrics of sums, counts, conditions                                             | SQL that gives the same number, blanks included                               |
| `AT` `OVER` `UP TO` `SHARE OF` `LAST` `REACHING` `OPEN UNTIL` `AVERAGE(… BY …)` | No words for it, and other tools pass over them. They are in the file in ours |
| A filter by a field of a linked table                                           | The same                                                                      |
| Calendar, stages, currency, levels, events, checks, inputs, scenarios           | The same                                                                      |
| Fields that are worked out, clock times, what a column holds                    | The same. A metric or link that needs such a field is passed over too         |
| Links from many to many, `<->`                                                  | The standard has none. They are in the file in our own words                  |
| Formats                                                                         | The same. `good:up` is `desired_direction`                                    |
| Comments, marks and suggestions                                                 | Stay here                                                                     |

- **A canvas that reads such a file gets the whole model back.** A metric that another tool changed on the way is read
  from the standard's words, and so is each one that is made of it.
- **SQL has another idea of nothing.** There, 5 minus nothing is nothing, also for two sums. The export writes this out in full, so
  that the numbers agree. The import keeps the short formula, `a - b`, and says for which metrics it can matter.
- **What would be another number is not brought in.** Windows and ranks, `LIKE` with capitals, a time compared with a
  day, and functions that are not in the language are left out with a reason and their SQL.
- Descriptions and synonyms of tables and fields are left out, since a model has no place for them yet.
- To bring a file into a model that is there, send `Imported::edits` as one suggestion.

## For a canvas

```rust
let changed = canvas_model::disk::change(root, "shop.model", &edits)?; // Or ModelFile::read(text).change(&edits)
engine.set_model(changed.file.metrics()?)?;                            // canvas_metrics::Engine
let page = serde_json::to_value(changed.file.view())?;                 // ModelView in src/model
```

`edits` are the page's `ModelEdit`s as JSON. `view.lines[].parts` has each line in parts for menus, and they go back
as they are or changed, so a metric can be made without typing a formula. `view.levels`, `view.links` and
`engine.dates()` are plain data for a press on a bar.

## Is it right?

- `tests/file.rs`: the twelve metrics that were worked out by hand give the same answers out of a file that was made from
  menus alone.
- `tests/standard.rs`: what comes back from the standard, with and without our own words in it.
- When it was written, 15,000 random metrics were exported and worked out by a SQL database on random tables with blanks,
  and imported again. All gave the numbers of our own engine. The exports also fit the standard's JSON schema.
