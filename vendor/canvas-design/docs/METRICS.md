# Metrics

A metric is one line that reads like a spreadsheet's formulas. `engine/crates/canvas-metrics` works metrics out, in
a canvas's engine and, as WebAssembly, in its page and in an exported file. It takes finished tables and has no
clock, no files and no network. `src/metrics` loads it in a page.

```metrics
table Sales from shops.sheet!Sales date:Date
table Shops from shops.sheet!Shops
table Targets from targets.csv
table Stock from stock.csv
link Sales[Shop] -> Shops[Shop]
link Targets[Shop] -> Shops[Shop]
link Stock[Shop] -> Shops[Shop]
calendar year:Feb week:Sunday
season "Holiday" 2026-11-20 to 2026-12-31
currency EUR
stages People[Reached] "Applied" > "Interview" > "Offer" > "Hired"
column Tickets[Opened] is date, day first
input price_rise = 0 from -0.2 to 0.3 step 0.01 "Price rise" percent
Tickets[Days open] = Tickets[Closed] - Tickets[Opened]
Tickets[How long] = IF(Tickets[Days open] <= 7, "To 7 days", "Over 7 days")

revenue = SUM(Sales[Revenue]) "Revenue" currency good:up
target = SUM(Targets[Target])
gap = revenue - target "Against target" currency good:up note:"Targets are set each month."
average_order = revenue / SUM(Sales[Orders]) currency2
north = revenue WHERE Shops[Region] = "North"
part = revenue SHARE OF ALL Shops percent
growth = revenue / (revenue AT LAST YEAR) - 1 percent
stock = LAST(Stock[Units] BY Stock[Shop])
reached = COUNT(People) REACHING People[Reached]
open_tickets = COUNT(Tickets) OPEN UNTIL Tickets[Closed]
per_shop = AVERAGE(revenue BY Sales[Shop]) "Average revenue per shop" currency
planned = revenue * (1 + price_rise)

check revenue = 1082292 WHERE Calendar[Year] = 2026
```

These lines are kept in the model file, which also has levels, events, queries and suggestions:
[MODEL.md](MODEL.md). Names do not care about
capitals. A table whose name has spaces stands in single quotes: `'Our shops'[Region]`.

`currency` says what every amount is in, with the three letters of its code. An answer has it on each column that is
shown as an amount, and `currencySign` in `src/metrics` gives its sign. Nothing is converted, so a model has one.
`stages` gives the order of a field's values. Its groups then stand in that order, stages without a row included when a
metric is `REACHING`, and `People[Reached] >= "Interview"` means that stage or a later one.

## Inputs: what if

`input price_rise = 0 from -0.2 to 0.3 step 0.01 "Price rise" percent` is a number that a reader can move: where it starts,
its lowest and highest value, and the step of its slider. A label, a format and `note:"…"` can follow.

- A formula uses it by its name, like a metric: `revenue * (1 + price_rise)`. It also stands inside a sum,
  `SUM(Sales[Units] * (Sales[Price] + extra))`, and in a condition, `COUNT(Orders) WHERE Orders[Value] > large`. So no metric
  can have the same name.
- A question says what was moved, `"inputs": { "price_rise": 0.05 }`. All others are at their start, and so is every input for
  a check. A value outside the range is refused, never cut off.
- A field that the model works out cannot use one, since it is there before anybody asks. A metric can do the same in its sum.
- `describe` lists the inputs that move a metric.
- `seek` finds the value at which a metric reaches a goal: `{ "question": { "metrics": ["planned"] }, "input": "price_rise", "goal": 1200000 }`.
  It stays within the range, says whether the goal was `reached`, and gives the closest (`best`: the value and the number) when
  it was not. `flat` means that the metric does not go by this input, and `jumps` that it skips the goal, as a count does.
- An input can be asked for like a metric, to show where it is.

`scenario "Bold" price_rise 0.1, shops 14` keeps values for some inputs under a name. All scenarios together are one more
field, `Inputs[Scenario]`:

- In `by` it gives a row for each scenario, with any other groups beside it. `Base` comes first, with every input at its start.
  When the question has `inputs` of its own, `Yours` comes last, with those.
- In `where` it picks one scenario, and all numbers follow it. The question's own `inputs` go on top. Without the group, more
  than one scenario is refused, since numbers cannot follow two.
- Such an answer has no `total`, and a top five does not go with it.

## Fields worked out from others

`Tickets[Days open] = Tickets[Closed] - Tickets[Opened]` gives a table one more field, worked out for each row. After that it
is a field like any other: it divides and filters, stands in metrics, links and other fields, and can be the date of its table.
Its formula takes the fields of its own table, of those that it is linked to, and of the calendar, but no metrics. The order of
the lines does not matter. `note:"…"` can follow.

- **Bands** are an `IF` that ends in texts, `IF(T[Days] <= 7, "To 7 days", IF(T[Days] <= 30, "8 to 30 days", "Over 30 days"))`.
  Groups stand in the order in which the formula names them, unless a `stages` line says another one.
- **What nobody filled in stays blank.** Where a part of a sum is blank, so is the field, and an `IF` is blank when nobody
  can say whether its condition holds. So a ticket that is still open is in no band. `IF(T[Closed] IS BLANK, "Open", …)` gives
  it one, and `IFBLANK(T[Extra], 0)` counts a blank as 0. This is how SQL has it.
- **A field that cannot be worked out stops only what needs it.** `wrong_fields` says why.
- The file of the table must not have a field of the same name.

## Clock times and lengths of time

A file has them as text. These three take them, and a date with a time as well:

| Words                           | What they give                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `HOUR(Runs[Planned])`           | The hour, from 0 to 23. A bus at `25:10` has the hour 25                                    |
| `SECONDS(Runs[Took])`           | The seconds since midnight, or of a length of time. Divide by 60 or 3600 for a metric       |
| `SECONDS(Runs[From], Runs[To])` | The seconds from one to the other. Between two dates with a time, the days in between count |
| `DAY(Runs[Left at])`            | The day of a date with a time. `DAY(b) - DAY(a)` is the days between them                   |

They read `07:45`, `07:45:10`, `7:45 pm`, `2 h 10`, `45 min`, and with a fraction minutes and seconds: `1:05.32`, `58.90`. Two
parts without a fraction are always hours and minutes, so a song of `3:45` is `SECONDS(…) / 60` seconds. Any other text is the
error `bad_value`. Texts have no day, so from `23:58` to `00:04` it is minus 86,040 seconds. A field can put that right, with
`IF(T[Raw] < -43200, T[Raw] + 86400, T[Raw])`.

## What a column holds

`column Orders[Placed] is date, day first` keeps what somebody said about a column whose texts can mean two things. It is `number`,
`text`, `date` or `yes or no`. A date can be `day first` or `month first`, a number can have a `decimal comma`, and `empty "n/a" "-"`
names the texts that stand for nothing. The engine takes tables as they come. Whoever reads the file goes by these lines:
`canvas_tables::settle` puts them in the place of what the file seemed to hold, and gives back the doubts that are left.

## The words

| Words                                                                                            | What they do                                                                           |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `SUM` `AVERAGE` `MIN` `MAX` `MEDIAN` `STDEV`                                                     | One number from a field, or from a sum over fields: `SUM(Sales[Price] * Sales[Units])` |
| `PERCENTILE(Orders[Amount], 0.9)`                                                                | The value that nine in ten do not pass, between two values if need be                  |
| `COUNT(Orders)` `COUNT(Orders[Code])`                                                            | Rows, or rows where the field is filled                                                |
| `COUNTUNIQUE(Orders[Customer])`                                                                  | How many different values                                                              |
| `LAST(Stock[Units])`                                                                             | What there was on the last day that has any. It is never added up over time            |
| `LAST(Stock[Units] BY Stock[Shop])`                                                              | The same, with a last day for each shop. `FIRST` takes the first day                   |
| `+ - * /` `ROUND` `ABS` `IF` `IFBLANK`                                                           | As in a sheet                                                                          |
| `HOUR` `SECONDS` `DAY`                                                                           | Take a time apart. See above                                                           |
| `= <> < <= > >=` `AND` `OR` `NOT` `IN (…)` `BETWEEN … AND …` `IS BLANK` `CONTAINS` `STARTS WITH` | Conditions                                                                             |
| `AVERAGE(revenue BY Orders[Customer])`                                                           | One number of what each customer has. See [Per customer](#per-customer)                |
| `COUNTUNIQUE(Orders[Customer] WHERE orders > 1)`                                                 | How many customers have more than one order                                            |
| `x WHERE condition`                                                                              | Only some rows. Also inside: `COUNT(Orders WHERE Orders[Amount] > 500)`                |
| `x AT LAST YEAR` `AT 3 MONTHS AGO` `AT PREVIOUS PERIOD`                                          | The same, earlier                                                                      |
| `x OVER LAST 28 DAYS` `OVER YEAR TO DATE` `OVER ALL TO DATE`                                     | A window that ends where the period ends                                               |
| `target UP TO Sales`                                                                             | Only up to the last day that the table has, today and after every refresh              |
| `COUNT(People) REACHING People[Reached]`                                                         | Each stage counts all who got at least that far. The field needs a `stages` line       |
| `COUNT(Tickets) OPEN UNTIL Tickets[Closed]`                                                      | What had begun and not ended at the end of the period                                  |
| `x OF ALL Shops` `OF ALL Shops[Region]` `OF TOTAL`                                               | The whole, whatever the groups are                                                     |
| `x SHARE OF ALL Shops` `SHARE OF TOTAL`                                                          | The part of that whole                                                                 |

`Calendar` is always there: `Date`, `Week`, `Month`, `Quarter`, `Year`, `Month of year`, `Quarter of year`, `Weekday`
and `Season`. Dates are written as `2026-06-30`, months as `2026-06`.

`WHERE` after a sum needs brackets, `(revenue - cost) WHERE …`, because without them it could mean only the last part.

## Per customer

A metric can be worked out for each customer, and those numbers taken together:

```metrics
orders = COUNT(Orders)
revenue = SUM(Orders[Amount])
per_customer = AVERAGE(revenue BY Orders[Customer])
regulars = COUNTUNIQUE(Orders[Customer] WHERE orders > 1)
per_regular = AVERAGE(revenue BY Orders[Customer] WHERE orders > 1)
best_month = MAX(revenue BY Calendar[Month])
```

- After `BY` stands any field, a part of the calendar, or several of them: `AVERAGE(revenue BY Orders[Customer], Calendar[Month])`
  is what a customer brings in a month in which they buy. `SUM` `AVERAGE` `MIN` `MAX` `MEDIAN` `STDEV` `COUNT` and
  `PERCENTILE(revenue, 0.9 BY Orders[Customer])` take the numbers together. What stands before `BY` can be a whole
  formula with a metric in it, also another one with `BY`.
- **It is worked out anew for each row of the answer.** By month, the average is that of the customers of that month, with
  what they brought in it.
- **It is the number that a table of customers would give:** ask for the metric by customer and take its column together.
  Somebody without rows is not in that table, and does not count as 0. Rows without a customer belong to nobody and are
  left out.
- **After `WHERE`, a condition on a field picks rows, and one on a metric picks customers.** The rows come first:
  `AVERAGE(revenue BY Orders[Customer] WHERE Orders[Channel] = "Web" AND orders > 1)` is about those with more than one order
  on the web.
- **Who never ordered** is found in the table of the customers: `COUNTUNIQUE(Customers[Name] WHERE orders = 0)`.
- **A filter goes the same way.** `"where": ["orders > 1 BY Orders[Customer]"]` keeps the rows of those customers, for the
  whole question. They are found once, among what the other filters let through, and not anew for each group. Several such
  filters do not see each other.
- With a part of the calendar after `BY`, `AT`, `OVER` and `UP TO` stand inside the brackets,
  as in `MAX(revenue AT LAST YEAR BY Calendar[Month])`, because outside they could mean two things. Only whole years may stand
  outside. `REACHING` does not go with `BY`.
- `LAST(Stock[Units] BY Stock[Shop])` is older and something else: a last day for each shop, and then the sum.
- `behind` gives the rows of those who count. Where it depends on more than one field who does, it says that the rows
  cannot be listed.

## Links from many to many

A customer can have more than one tag, and a tag more than one customer. `link Tags[Customer] <-> Customers[Customer]` says
so: a row of either table can belong to many of the other. Then sales can be divided and filtered by tag, although a sale
has only a customer.

- **A row counts once for each value that it has, and once in a total.** A sale to somebody who is “New” and “Local”
  counts under both. The total counts it once, so it is less than the sum of its parts. Two rows with the same tag for the same customer
  count as one.
- **The answer says when that happens:** the note `overlap` names the metric and the field whose values share rows. It is
  there only when a row in this answer really counts twice, and not for an average or a rate, whose parts never add up.
  `SUM(revenue BY Tags[Tag])` takes such parts together on purpose, and its note says that it counts some rows more than once.
- **All filters on the other table are about one and the same row of it.** `Tags[Tag] = "New" AND Tags[Since] > 2025-06-01`
  finds the customers who became new after that day. `Tags[Tag] <> "New"` finds those who have some other tag, also when
  they have that one as well. A filter that mixes a field of that table with one from this side is refused.
- **Its fields divide and filter, and no more.** A row has no single value for them, so they cannot stand in a formula for
  rows, after the `BY` of `LAST`, in `REACHING` or in `OPEN UNTIL`. The problem is `several`. Where no row has more than one match,
  as from a tag to its customer, they can.
- **It never changes a number that was there without it.** A way over links with `->` goes first. Between two tables
  without one, two ways are refused as always.
- **No date comes back over it.** The first table can go by a date of the second where each of its rows has one match. The
  second never goes by a date of the first, unless its line says so.
- Rows without a match count under a blank, as with any link. The report on the link says for both directions how many
  there are, how many match more than one (`several`), and how many the largest number of matches is (`most`).
- The calendar cannot be in such a link.

## The rules

- **Everything is worked out anew for each row of an answer.** An average or a share in a total is that of all the
  rows, and never the sum or the mean of the numbers above it.
- **Each table is added up on its own, and then matched.** Three sales of one month never count its target three times.
  A link with `->` leads from many rows to one. When the one side has a value twice, the question is refused. For
  that there is a link from many to many, below.
- **A part of the calendar can be in a link,** before the arrow and beside a field of the table whose date it is:
  `link Meals[Rota], Calendar[Weekday] -> Menu[Week], Menu[Day]`. For a link by the calendar alone, give the table a field
  first: `Visits[Weekday] = Calendar[Weekday]`. Weekdays and months match their short forms, so `Mon` is `Monday`.
- **Rows without a match stay.** They count under a blank, and the report on the links says how many there are.
- **Decimals add up exactly.** A number column whose values have at most nine decimals is kept as decimals. Numbers from
  a sheet are first rounded to 15 digits, as a sheet shows them.
- **A blank is nothing, and not 0.** The sum of no rows is blank, and the count of no rows is 0. A blank equals only a
  blank. Times or divided by something it stays a blank.
- **In a sum, a blank amount changes nothing, and any other blank is no answer.** Amounts are `SUM`, `COUNT`,
  `COUNTUNIQUE`, `LAST` and `FIRST`, their sums, and an amount times something or divided by a written number. So
  `revenue - target` is minus the target when nothing was sold. A blank rate, average or largest value stays blank, and
  so does anything blank plus or minus a written number: `revenue / (revenue AT LAST YEAR) - 1` is blank for the first
  year, and never -100%. `IFBLANK(revenue, 0)` says that a blank is to count as 0.
- **Within a row it is the same.** `SUM(Sales[Price] - Sales[Discount])` takes a discount that nobody filled in for nothing.
  An average, a median, a smallest or largest value and a count take only the rows where both sides are there, so
  `AVERAGE(T[A] - T[B])` leaves out a row without `B`. `IFBLANK(T[B], 0)` counts it as 0.
- **What cannot be worked out is an error, and never a guess:** `divided_by_zero`, `needs_period` for an earlier time
  when neither a group nor a filter says earlier than what, and `bad_value` when a value in the source is an error.
- **A table goes by one date:** the one its line names, its only one, or that of a table it is linked to.
  That date is the calendar's for a metric over this table. For a metric over another table that is linked to it, it
  is a field like any other: revenue by the year in which a shop opened has nothing to do with when the sales were.
- **An earlier period is as long as the current one so far.** When the data ends on 15 February, February is compared
  with 1 to 15 February a year ago, and the answer says so in its notes. The data ends on the first day at which one
  of the metric's tables ends, or on the question's `as_of`. Tables that are only looked up, such as the shops, do not count for this.
- **Two tables that end on different days are not even, and the answer says so.** With sales up to 15 February beside a
  target for February or for the year, the target gets the note `uneven_end` with the day, and in
  `lacks` how many of the target's days have no sales yet. Nothing is cut or spread by itself. `target UP TO Sales` leaves out the targets dated after the last sale, so it moves with the data. A target
  for a whole month that has begun still counts in full, since its rows do not say how it is spread over the
  days, and keeps its note.
- **A table whose rows are all dated on the first day of a month, quarter or year has a row for each whole one.** Its data
  reaches to the end of the last. A table with a single such row leaves that open.
- **Weeks are compared with weeks,** 52 of them back for a year, so that both have the same weekdays. With months of
  whole weeks (`weeks:4-5-4`) it is the week of the same number, and a 53rd week has none before it.
- **The same goes for tables that start on different days.** Sales of three years beside the targets of the last one get the
  note `uneven_start`, which names the first day of the targets. By year or by month there is nothing to say, since
  the periods without a target show none. In a table without a row for each period, fewer than 28 days are no reason for it.
- **A table can be without its rows for a while,** such as the result of a query that has not run. Only what needs them waits, with the
  problem `no_data` that names the table. That includes what a link would reach through that table, and a date or a second way that may
  be found there: an answer that goes around it would be a guess.
- **A running total stops where the first of its tables ends.** The periods after it are blank or not there, and the note `uneven_end` says
  which table it was.
- **A window that would begin before the data is blank,** with a note.
- **An earlier window needs no period.** `(revenue OVER LAST 28 DAYS) AT 28 DAYS AGO` goes back from the last day of the data
  when the question names no days. `AT PREVIOUS PERIOD` still needs one.
- **What is open is never added up over time.** A month has what was open at its end, and the month that is not over what
  is open on the last day that is known, which can be an end as well as a beginning. Something that ends on a day is no
  longer open at the end of it. A blank end, or one in the year 9999, is still open. In `OPEN UNTIL`, a filter on
  the calendar picks the days to look at, and one inside the aggregate is about the day on which something began.
- **Ends that are only planned** can lie far in the future, such as those of contracts. Then the answer has the note
  `later_ends`, and `(COUNT(Contracts) OPEN UNTIL Contracts[Ends]) UP TO Contracts` looks at the day of the last beginning.
- **A stage counts everybody who got at least that far,** also when nobody stopped there. A value that is no stage, or a
  blank, counts for itself alone, and the note `outside_stages` names it. A press on a stage gives the same number, and
  `behind` its rows.
- **`LAST` finds its day in the whole table,** not in the shop or region that is looked at. A shop with nothing on that
  day has nothing. Where shops are counted on different days, `BY` gives each its own.
- **`OF ALL Shops` also leaves out the filters on shops,** so a share stays that of all. `OF TOTAL` keeps the filters.
- **A check** compares its number to as many decimals as it is written with.

## A question and its answer

```json
{
  "metrics": ["revenue", { "name": "margin", "is": "revenue - SUM(Sales[Cost])" }],
  "by": ["Shops[Region]", "Calendar[Month]"],
  "where": ["Calendar[Year] = 2026", { "field": "Shops[Shop]", "is": ["Harbor"] }],
  "order": [{ "by": "revenue", "down": true }],
  "total": true,
  "inputs": { "price_rise": 0.05 }
}
```

`src/metrics/index.ts` has the types of both. A value that an answer gives, such as a month, goes back as it is into
`is`, so a press on a bar needs no text. `behind` gives the rows that a number was added up from, `describe` what a
metric is made of and which fields can divide it, `wrong_dates` which date of the model is no date of its table, `wrong_fields` which field cannot be worked out, and `read` and `write` turn a line into parts and back, for menus.

Later options get a place beside `each` and `ranges` in a group, so that questions that are already saved keep their
meaning.

### Numbers in ranges

A histogram asks for `"by": [{ "field": "Orders[Value]", "ranges": 50 }]`, with any metric and any other groups beside it.

- A range is the value `{ "least": 50, "below": 100 }`. A number on an edge belongs to the range that begins there.
- Edges are multiples of the width, so a filter never moves them. All ranges from the lowest to the highest that has
  rows are in the answer, for each of the other groups too: an empty one counts 0. Rows without a number come last,
  under a blank.
- `"ranges": { "width": 50, "from": 0, "to": 500 }` has an open range at each end, `{ "below": 0 }` and
  `{ "least": 500 }`, so that a few very large numbers do not press all others together. One end alone works too. An end
  between two edges moves outwards to the next.
- `"ranges": "auto"` picks what suits the whole field, whatever is filtered: a round width (1, 2 or 5 times a power of
  ten) that cuts all but the lowest and highest hundredth into 10 to 25 ranges, and an open end where other numbers lie
  far outside. An object without a width picks the width for its ends.
- The answer's column says what was used, and that can go into the next question:
  `{ "field": { "name": "Orders[Value]", "ranges": { "width": 50, "to": 500 } } }`.
- A press on a range filters with the value as it is, and with several at once:
  `{ "field": "Orders[Value]", "is": [{ "least": 50, "below": 100 }] }`. In words that is
  `Orders[Value] >= 50 AND Orders[Value] < 100`.
- More than 1,000 ranges are refused, and so is a top five of them. Only a field of a table has ranges, also one that is
  worked out. A metric has none.

## Is it right?

- `tests/twelve.json`: twelve metrics worked out by hand, with the sums written beside them.
- `tests/random.json`: questions on random tables, answered by `tests/oracle.py`, a slow and plain program that shares
  no code with the engine. It can write any number of new ones; its first lines say how.
- Fields that are worked out: 8,400 random formulas over blanks, dates and conditions gave the same as a SQL database for each row.
- `tests/ranges.rs`: each range of a histogram, picked as a filter, leaves as many rows as it counted. 4,798
  random questions with ranges and filters gave the same as a plain program with exact decimals.
- Metrics per customer: 12,300 random questions and 7,100 filters gave the same as asking for one row for each of them
  and taking those together in a plain program. `tests/each.rs` has cases worked out by hand.
- `tests/calendar.json`: weeks, months, quarters, years and blanks as plain values, for pivots to keep to as well.
- `scripts/metrics-parity.mjs` puts them all to the WebAssembly build too, and the answers must be the same text.

Measured in Node on a four-core cloud machine with `scripts/metrics-bench.mjs`, a million rows of six columns:

|                                         |                             |
| --------------------------------------- | --------------------------- |
| The module                              | 0.98 MB, 0.36 MB compressed |
| A million rows go in                    | 70 ms                       |
| Revenue by month after a filter changed | 20 to 35 ms                 |
| A field with bands is worked out        | 280 ms                      |
| Medians by shop                         | 30 ms                       |
| Amounts in ranges the engine picks      | 45 ms                       |
| An average of 50,000 customers          | 55 ms                       |
| The same for each of 36 months          | 1.2 s                       |
| Twelve widgets after one filter changed | 250 ms                      |

Fields are worked out again whenever the model or a table changes, and not for a question.

An answer with hundreds of thousands of rows takes seconds, most of it to put them in order.

## The open standard

The words were chosen beside Apache Ossie, the open format for semantic models (version 0.3 in development, read in
December 2026). Its datasets, relationships from many to one, and metrics are our tables, links and metrics, and
its `SUM`, `AVG`, `COUNT(DISTINCT …)`, `STDDEV`, `MEDIAN`, `PERCENTILE_CONT` and `FILTER (WHERE …)` have the same
meaning here. The model file imports and exports it: see [MODEL.md](MODEL.md).
