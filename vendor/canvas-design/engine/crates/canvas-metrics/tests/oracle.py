#!/usr/bin/env python3
"""Random tables, metrics and questions, answered the slow and plain way: for every cell of an answer, go
through all rows and keep those that count. It shares nothing with the engine but the rules in docs/METRICS.md.

    python3 oracle.py 12 40 > random.json      # what is committed: 12 models with 40 questions each
    python3 oracle.py 200 40 5 > /tmp/more.json  # another seed; METRICS_RANDOM=/tmp/more.json cargo test
"""
import json, math, random, sys
from datetime import date, timedelta
from fractions import Fraction as F
from itertools import product

UNITS = {"DAY": 0, "WEEK": 1, "MONTH": 2, "QUARTER": 3, "YEAR": 4}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
STAGES = ["First", "Second", "Third", "Fourth"]
STAGE = ("Cases", "Stage")
NEVER = date(9999, 12, 31)
WEEKDAYS = "Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split()
ONE = timedelta(days=1)
ERROR = {"error": "divided_by_zero"}
NEEDS = {"error": "needs_period"}


def add_months(d, n):
    y, m = divmod(d.year * 12 + d.month - 1 + n, 12)
    last = (date(y + (m == 11), (m + 1) % 12 + 1, 1) - ONE).day
    return date(y, m + 1, min(d.day, last))


class Calendar:
    def __init__(self, first, week):
        self.first, self.week, self.known = first, week, {}

    def start(self, d, unit):
        if unit == "DAY":
            return d
        if unit == "WEEK":
            return d - timedelta(days=(d.weekday() - self.week) % 7)
        size = {"MONTH": 1, "QUARTER": 3, "YEAR": 12}[unit]
        return add_months(date(d.year, d.month, 1), -((d.month - self.first) % size))

    def end(self, d, unit):
        s = self.start(d, unit)
        if unit in ("DAY", "WEEK"):
            return s + timedelta(days=1 if unit == "DAY" else 7)
        return add_months(s, {"MONTH": 1, "QUARTER": 3, "YEAR": 12}[unit])

    def back(self, d, unit, n):
        if unit in ("DAY", "WEEK"):
            return d - timedelta(days=n * (1 if unit == "DAY" else 7))
        return add_months(d, -n * {"MONTH": 1, "QUARTER": 3, "YEAR": 12}[unit])

    def year(self, d):
        return self.start(d, "YEAR").year + (self.first != 1)

    def part(self, d, part):
        """What a condition compares, and what an answer shows."""
        if d is None:
            return None
        if (d, part) not in self.known:
            self.known[d, part] = self.work_out(d, part)
        return self.known[d, part]

    def work_out(self, d, part):
        if part.upper() in ("WEEK", "MONTH", "QUARTER"):
            return self.start(d, part.upper()).isoformat()
        return {"Date": d.isoformat, "Year": lambda: self.year(d), "Weekday": lambda: WEEKDAYS[d.weekday()],
                "Month of year": lambda: MONTHS[d.month - 1],
                "Quarter of year": lambda: "Q%d" % ((d.month - self.first) % 12 // 3 + 1)}[part]()


SPANS = {"Date": "DAY", "Week": "WEEK", "Month": "MONTH", "Quarter": "QUARTER", "Year": "YEAR",
         "Month of year": "MONTH", "Quarter of year": "QUARTER"}


# Values: None is a blank, a dict is an error.
def two(op, a, b):
    for x in (a, b):
        if isinstance(x, dict):
            return x
    if op in "+-":
        if a is None and b is None:
            return None
        a, b = a or F(0), b or F(0)
        return a + b if op == "+" else a - b
    if a is None or b is None:
        return None
    if op == "*":
        return a * b
    return ERROR if b == 0 else a / b


AMOUNTS = ("SUM", "COUNT", "COUNTUNIQUE", "LAST", "FIRST")


def blank(x):
    """What a blank of this metric is: never there, nothing, or no answer."""
    if x[0] == "number":
        return "never"
    if x[0] == "agg":
        return "nothing" if x[1] in AMOUNTS else "unknown"
    if x[0] == "share":
        return "unknown"
    if x[0] != "two":
        return blank(x[1])
    kinds = [blank(x[2]), blank(x[3])]
    if x[1] == "*":
        return "nothing" if "nothing" in kinds else "never" if kinds == ["never"] * 2 else "unknown"
    if x[1] == "/":
        return kinds[0] if kinds[1] == "never" else "unknown"
    return kinds[0] if kinds[0] == kinds[1] else "unknown"


def holds(op, a, b):
    if op == "IN":
        return a in b
    if op == "=":
        return a == b
    if op == "<>":
        return a != b
    if a is None:
        return False
    if op == "FROM":  # a stage, or one after it
        return a in STAGES and STAGES.index(a) >= STAGES.index(b)
    return {"<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b}[op]


def aggregate(what, values, p):
    values = [v for v in values if v is not None]
    if what == "COUNT":
        return F(len(values))
    if what == "COUNTUNIQUE":
        return F(len(set(values)))
    if not values:
        return None
    if what == "SUM":
        return sum(values, F(0))
    if what == "AVERAGE":
        return sum(values, F(0)) / len(values)
    if what in ("MIN", "MAX"):
        return min(values) if what == "MIN" else max(values)
    if what == "STDEV":
        if len(values) < 2:
            return None
        mean = sum(values, F(0)) / len(values)
        return F(math.sqrt(sum((v - mean) ** 2 for v in values) / (len(values) - 1)))
    values.sort()
    at = (len(values) - 1) * (F(1, 2) if what == "MEDIAN" else F(p))
    low = int(at)
    high = min(low + 1, len(values) - 1)
    return values[low] + (values[high] - values[low]) * (at - low)


class World:
    def __init__(self, r):
        self.r = r
        self.cal = Calendar(r.choice([1, 1, 2, 7]), r.choice([0, 6]))
        begin = date(2024, r.randint(1, 12), r.randint(1, 28))
        length = r.choice([40, 200, 500, 800])
        day = lambda: begin + timedelta(days=r.randrange(length))
        shops = ["Old Mill", "Harbor", "Station", "Hill", "Pier"][: r.randint(2, 5)]
        self.shops = [{"Shop": s, "Region": r.choice(["North", "South", "East", None]),
                       "Opened": begin + timedelta(days=r.randrange(-60, length)) if r.random() > 0.1 else None} for s in shops]
        some = shops + ["Closed one"]
        self.tables = {"Shops": self.shops, "Sales": [], "Targets": [], "Stock": [], "Cases": []}
        for _ in range(r.choice([5, 60, 120])):
            self.tables["Sales"].append({
                "Date": day() if r.random() > 0.03 else None,
                "Shop": r.choice(some) if r.random() > 0.03 else None,
                "Item": r.choice(["Lamp", "Chair", "Table", None]),
                "Revenue": F(r.randrange(-2000, 30000), 100) if r.random() > 0.1 else None,
                "Orders": F(r.randrange(0, 6)) if r.random() > 0.1 else None})
        month = date(begin.year, begin.month, 1)
        while month < begin + timedelta(days=length):
            for s in shops:
                if r.random() < 0.7:
                    self.tables["Targets"].append({"Month": month, "Shop": s, "Target": F(r.randrange(0, 90000), 100)})
            month = add_months(month, 1)
        if not self.tables["Targets"]:
            self.tables["Targets"].append({"Month": begin, "Shop": shops[0], "Target": F(5)})
        for _ in range(40):
            self.tables["Stock"].append({"Date": day(), "Shop": r.choice(shops),
                                         "Units": F(r.randrange(0, 50)) if r.random() > 0.1 else None})
        for _ in range(r.choice([4, 40])):
            began, days = day() if r.random() > 0.05 else None, r.randrange(-3, 90)
            ended = r.choice([None, NEVER]) if r.random() < 0.3 else (began or begin) + timedelta(days=days)
            self.tables["Cases"].append({
                "Date": began, "Ended": ended, "Shop": r.choice(some), "Stage": r.choice(STAGES[:3] + ["Gone", None]),
                "Cost": F(r.randrange(0, 9000), 100) if r.random() > 0.1 else None})
        for name, rows in self.tables.items():
            for row in rows:
                row["day"] = row.get("Date", row.get("Month"))
                row["shop"] = next((s for s in self.shops if s["Shop"] == row["Shop"]), None)
        self.days = {t: [x["day"] for x in rows if x["day"]] for t, rows in self.tables.items() if t != "Shops"}

    def end(self, table, opened):
        ends = [row["Ended"] for row in self.tables["Cases"] if row["Ended"] and row["Ended"].year < 9999]
        return max([self.reach(table)] + ends * opened)

    def reach(self, table):
        """The last day that a table counts for. Rows that are all on the first of a period stand for all of it."""
        days = self.days[table]
        if max(days) == min(days):
            return max(days)
        for unit in ("YEAR", "QUARTER", "MONTH"):
            if all(self.cal.start(d, unit) == d for d in days):
                return self.cal.end(max(days), unit) - ONE
        if (max(days) - min(days)).days >= 14 and all(self.cal.start(d, "WEEK") == d for d in days):
            return max(days) + timedelta(days=6)
        return max(days)

    def sure(self, table):
        days = self.days[table]
        return max(days) != min(days) or days[0].day != 1

    def get(self, row, field):
        table, column = field
        if table == "Calendar":
            return self.cal.part(row["day"], column)
        if table == "Shops":
            value = row["shop"] and row["shop"][column]
            return value.isoformat() if isinstance(value, date) else value
        return row[column]

    # Which rows a number is for: conditions, groups as (field, value) and stretches of days.
    def rows(self, table, at):
        for row in self.tables[table]:
            if at.runs is not None and (row["day"] is None or not any(a <= row["day"] < n for a, _, n in at.runs)):
                continue
            if all(holds(op, self.get(row, f), v) for f, op, v in at.conditions) and \
                    all(self.get(row, f) == v for f, v in at.groups):
                yield row


class Around:
    """What the question and the words around an aggregate say. Days are only cut into stretches once something
    moves them. Until then they are conditions like any other."""

    def __init__(self, groups, conditions, as_of):
        self.groups, self.conditions, self.as_of = groups, conditions, as_of
        self.stages, self.open = None, None
        self.runs, self.steps, self.moved, self.short, self.dropped = None, [], False, False, False

    def copy(self):
        a = Around(list(self.groups), list(self.conditions), self.as_of)
        a.steps, a.dropped, a.stages, a.open = list(self.steps), self.dropped, self.stages, self.open
        return a


def span(f):
    return f[0] == "Calendar" and f[1] in SPANS


class Asking:
    def __init__(self, w, fields, begin, end):
        self.w, self.fields, self.begin, self.end = w, fields, begin, end

    def cut(self, at, table):
        """The days that the groups and filters leave, as stretches of (from, to, the end for now)."""
        if at.moved:
            return
        day, runs = self.begin, []
        tests = [(f, op, v) for f, op, v in at.conditions if span(f)] + \
                [(f, "=", v) for f, v in at.groups if span(f)]
        while day < self.end:
            if all(holds(op, self.w.cal.part(day, f[1]), v) for f, op, v in tests):
                if runs and runs[-1][1] == day:
                    runs[-1][1] = day + ONE
                else:
                    runs.append([day, day + ONE])
            day += ONE
        units = [SPANS[f[1]] for f, _ in at.groups if span(f)]
        self.each = min(units, key=UNITS.get) if units else None
        at.bounded = bool(tests)
        at.runs = [(a, b, min(b, at.as_of + ONE)) for a, b in runs if a <= at.as_of]
        at.conditions = [c for c in at.conditions if not span(c[0])]
        at.groups = [g for g in at.groups if not span(g[0])]
        at.moved = True

    def back(self, runs, unit, n):
        c, out = self.w.cal, []
        for a, b, now in runs:
            long = (b - a).days
            if self.each == "WEEK" or (long == 7 and c.start(a, "WEEK") == a):
                days = {"YEAR": 364, "QUARTER": 91, "MONTH": 28, "WEEK": 7, "DAY": 1}[unit] * n
                out.append(tuple(x - timedelta(days=days) for x in (a, b, now)))
            elif long <= 7 or unit in ("DAY", "WEEK"):
                there = c.back(a, unit, n)
                out.append((there, there + (b - a), there + (now - a)))
            else:
                end = lambda d: c.back(d, unit, n) if d.day == 1 else c.back(d - ONE, unit, n) + ONE
                out.append((c.back(a, unit, n), end(b), end(now)))
        return out

    def reaching(self, at, table):
        """Turns what is said about stages into a condition: all that got as far as the first one that is let through.
        Second, whether this stage is there for groups with rows in any stage."""
        tests, group = at.stages
        let = [v for v in STAGES + ["Gone", None] if all(holds(op, v, x) for _, op, x in tests)]
        if group is not None and group[0] not in let:
            return [(STAGE, "IN", ["nothing"])], [(STAGE, "IN", ["nothing"])]
        if group is None and not tests:
            return [], []

        def far(values):
            listed = [STAGES.index(v) for v in values if v in STAGES]
            return (STAGES[min(listed):] if listed else []) + [v for v in values if v not in STAGES]

        own = [(STAGE, "IN", far(let if group is None else [group[0]]))]
        listed = [v for v in let if v in STAGES]
        return own, [(STAGE, "IN", far(listed))] if group is not None and group[0] in STAGES else own

    def still_open(self, x, at, seen):
        _, what, table, field, own, by, p = x
        days = Around([g for g in at.open[1]], list(at.open[0]), at.as_of)
        others = [(f, op, v) for f, op, v in days.conditions + [(f, "=", v) for f, v in days.groups] if not span(f)]
        days.open, day, first = True, None, min(self.w.days[table])
        steps, bad = list(at.steps), False
        self.cut(days, table)
        while steps:
            step = steps.pop(0)
            if not self.step(days, step, table, steps):
                bad = True
                break
        begins = [a for a, b, n in days.runs]
        day = max((n - ONE for _, _, n in days.runs), default=None) if not bad else self.end - ONE
        while day and not bad and not (any(a <= day < n for a, _, n in days.runs) and
                                       all(holds(op, self.w.cal.part(day, f[1]), v) for f, op, v in others)):
            day = day - ONE if day > min(begins) else None
        if day is None or day < first:
            seen.append((table, at.dropped, 0))
            return F(0) if what.startswith("COUNT") else None
        at = at.copy()
        at.conditions = at.conditions + own
        shown = at.copy()
        if at.stages:
            one, all_of = self.reaching(at, table)
            at.conditions, shown.conditions = at.conditions + one, at.conditions + all_of
        life = lambda row: row["day"] and (row["Ended"] or NEVER) > row["day"] and row["day"] <= day and \
            (what != "SUM" or row[field] is not None)
        seen.append((table, at.dropped, sum(1 for row in self.w.rows(table, shown) if life(row))))
        if bad:
            return NEEDS
        rows = [row for row in self.w.rows(table, at) if life(row) and (row["Ended"] or NEVER) > day]
        return aggregate(what, [F(1) if field is None else row[field] for row in rows], p)

    def step(self, at, step, table, later=()):
        self.cut(at, table)
        runs, c = at.runs, self.w.cal
        if step[0] == "AT" and not at.bounded:
            if step[1] == "PREVIOUS" or not (at.open or any(s[0] == "OVER" for s in later)):
                return False
            if runs:
                end = max(now for _, _, now in runs)
                at.runs = runs = [(end - ONE, end, end)]
        if step[0] == "UP":
            last = self.w.reach(step[1])
            at.runs = [(a, b, min(now, last + ONE)) for a, b, now in runs if a <= last]
            return True
        at.bounded = True
        if step[0] == "AT":
            if step[1] == "PREVIOUS":
                if self.each:
                    at.runs = self.back(runs, self.each, 1)
                elif runs:
                    a, b = runs[0][0], runs[-1][1]
                    for unit in ("YEAR", "QUARTER", "MONTH"):
                        if c.start(a, unit) == a and c.start(b, unit) == b:
                            n = 0
                            while a < b:
                                a, n = c.end(a, unit), n + 1
                            at.runs = self.back(runs, unit, n)
                            break
                    else:
                        at.runs = [tuple(x - (b - a) for x in run) for run in runs]
            else:
                at.runs = self.back(runs, step[2], step[1])
        elif step[0] == "OVER" and runs:
            end = max(now for _, _, now in runs)
            if step[1] == "TO DATE":
                begin = c.start(end - ONE, step[2])
            elif step[1] == "ALL":
                begin = date(1900, 1, 1)
            else:
                begin = c.back(end, step[2], step[1])
                at.short |= begin < min(self.w.days[table])
            at.runs = [(begin, end, end)]
        return True

    def value(self, x, at, seen):
        """The value of a metric. `seen` gets the rows of every aggregate that all groups still divide."""
        kind = x[0]
        if kind == "number":
            return x[1]
        if kind == "two":
            a, b = self.value(x[2], at, seen), self.value(x[3], at, seen)
            if x[1] in "+-" and None in (a, b) and blank(x) == "unknown":
                return next((v for v in (a, b) if isinstance(v, dict)), None)
            return two(x[1], a, b)
        if kind == "where":
            at = at.copy()
            at.conditions += x[2]
            return self.value(x[1], at, seen)
        if kind == "REACHING":
            at = at.copy()
            group = [v for f, v in at.groups if f == STAGE]
            at.stages = ([c for c in at.conditions if c[0] == STAGE], group or None)
            at.groups = [g for g in at.groups if g[0] != STAGE]
            at.conditions = [c for c in at.conditions if c[0] != STAGE]
            return self.value(x[1], at, seen)
        if kind == "OPEN":
            at = at.copy()
            at.open = ([c for c in at.conditions if c[0][0] == "Calendar"], [g for g in at.groups if g[0][0] == "Calendar"])
            at.groups = [g for g in at.groups if g[0][0] != "Calendar"]
            at.conditions = [c for c in at.conditions if c[0][0] != "Calendar"]
            return self.value(x[1], at, seen)
        if kind in ("AT", "OVER", "UP"):
            at = at.copy()
            # Steps wait until the table is known, since a window looks at where its table begins.
            at.steps.append(x[2])
            return self.value(x[1], at, seen)
        if kind in ("of", "share"):
            wide = at.copy()
            if x[2] == "TOTAL":
                wide.dropped = bool(wide.groups) or at.dropped
                wide.groups = []
                if wide.stages and wide.stages[1]:
                    wide.stages, wide.dropped = (wide.stages[0], None), True
                if wide.open and wide.open[1]:
                    wide.open, wide.dropped = (wide.open[0], []), True
            elif x[2] == "Stage":
                gone = any(g[0] == STAGE for g in wide.groups) or bool(wide.stages and wide.stages[1])
                wide.dropped, wide.stages = gone or at.dropped, None
                wide.groups = [g for g in wide.groups if g[0] != STAGE]
                wide.conditions = [c for c in wide.conditions if c[0] != STAGE]
            else:
                gone = [("Shops", "Shop"), ("Shops", "Region"), ("Shops", "Opened")]
                wide.dropped = any(g[0] in gone for g in wide.groups) or at.dropped
                wide.groups = [g for g in wide.groups if g[0] not in gone]
                wide.conditions = [c for c in wide.conditions if c[0] not in gone]
            whole = self.value(x[1], wide, seen)
            if kind == "of":
                return whole
            return two("/", self.value(x[1], at, seen), whole)
        if at.open:
            return self.still_open(x, at, seen)
        _, what, table, field, own, by, p = x
        if at.stages:
            # Its own number, and for a stage that nobody reached whether its group has any other.
            at, shown = at.copy(), at.copy()
            one, all_of = self.reaching(at, table)
            at.stages = shown.stages = None
            at.conditions, shown.conditions = at.conditions + one, shown.conditions + all_of
            self.value(x, shown, seen)
            return self.value(x, at, [])
        dropped, before, at = at.dropped, at, at.copy()
        if not all(self.step(at, s, table, at.steps[i + 1:]) for i, s in enumerate(at.steps)):
            before = before.copy()
            before.conditions += own
            seen.append((table, dropped, sum(1 for _ in self.w.rows(table, before))))
            return NEEDS
        if at.short:
            seen.append((table, dropped, 0))
            return None
        at.conditions = at.conditions + own
        take = lambda row: F(1) if field is None else \
            (two("*", row["Revenue"], row["Orders"]) if field == "both" else row[field])
        if what in ("LAST", "FIRST"):
            if not at.moved:
                at.as_of = date(2999, 1, 1)
                self.cut(at, table)
            total, used = None, sum(1 for _ in self.w.rows(table, at))
            timed = [c for c in at.conditions if c[0][0] == "Calendar"] + \
                    [(f, "=", v) for f, v in at.groups if f[0] == "Calendar"]
            keys = {row[by] for row in self.w.tables[table]} if by else {None}
            for key in keys:
                days = [row["day"] for row in self.w.tables[table]
                        if (not by or row[by] == key) and take(row) is not None and row["day"]
                        and all(holds(op, self.w.get(row, f), v) for f, op, v in own + timed)
                        and any(a <= row["day"] < n for a, _, n in at.runs)]
                if days:
                    one = max(days) if what == "LAST" else min(days)
                    rows = [row for row in self.w.rows(table, at) if row["day"] == one and (not by or row[by] == key)]
                    total = two("+", total, aggregate("SUM", [take(row) for row in rows], None))
            seen.append((table, dropped, used))
            return total
        rows = list(self.w.rows(table, at))
        seen.append((table, dropped, len(rows)))
        return aggregate(what, [take(row) for row in rows], p)


# Writing it down in the language.
def text(x):
    kind = x[0]
    if kind == "number":
        return str(x[1])
    if kind == "two":
        return "(%s) %s (%s)" % (text(x[2]), x[1], text(x[3]))
    if kind == "where":
        return "(%s) WHERE %s" % (text(x[1]), " AND ".join(map(condition, x[2])))
    if kind == "AT":
        s = x[2]
        return "(%s) AT %s" % (text(x[1]), "PREVIOUS PERIOD" if s[1] == "PREVIOUS" else
                               "LAST YEAR" if s[1:] == (1, "YEAR") else "%d %sS AGO" % s[1:])
    if kind == "OVER":
        s = x[2]
        return "(%s) OVER %s" % (text(x[1]), "ALL TO DATE" if s[1] == "ALL" else
                                 "%s TO DATE" % s[2] if s[1] == "TO DATE" else "LAST %d %sS" % s[1:])
    if kind == "REACHING":
        return "(%s) REACHING Cases[Stage]" % text(x[1])
    if kind == "OPEN":
        return "(%s) OPEN UNTIL Cases[Ended]" % text(x[1])
    if kind == "UP":
        return "(%s) UP TO %s" % (text(x[1]), x[2][1])
    if kind in ("of", "share"):
        return "(%s) %sOF %s" % (text(x[1]), "SHARE " if kind == "share" else "",
                                 "TOTAL" if x[2] == "TOTAL" else "ALL Cases[Stage]" if x[2] == "Stage" else "ALL Shops")
    _, what, table, field, own, by, p = x
    inner = table if field is None else "Sales[Revenue] * Sales[Orders]" if field == "both" else "%s[%s]" % (table, field)
    inner += ", %s" % float(F(p)) if p else ""
    inner += " BY %s[%s]" % (table, by) if by else ""
    inner += " WHERE " + " AND ".join(map(condition, own)) if own else ""
    return "%s(%s)" % (what, inner)


def literal(f, v):
    if v is None:
        return None
    if f == ("Shops", "Opened") or f[0] == "Calendar" and f[1] in ("Date", "Week", "Month", "Quarter"):
        return v
    return '"%s"' % v if isinstance(v, str) else str(float(v)) if isinstance(v, F) else str(v)


def condition(c):
    f, op, v = c
    name = "%s[%s]" % f
    if op == "IN":
        return "%s IN (%s)" % (name, ", ".join(literal(f, x) for x in v))
    if v is None:
        return "%s%s IS BLANK" % ("NOT " if op == "<>" else "", name)
    return "%s %s %s" % (name, ">=" if op == "FROM" else op, literal(f, v))


def some_condition(w, calendar, sales, cases=False):
    r = w.r
    day = r.choice([d for days in w.days.values() for d in days])
    kinds = ["region", "shop", "opened"] + ["span"] * 4 * calendar + ["weekday"] * calendar + ["item", "size"] * sales + ["stage"] * 3 * cases
    kind = r.choice(kinds)
    if kind == "stage":
        return (STAGE, *r.choice([("=", r.choice(STAGES)), ("<>", "Second"), ("<>", None), ("FROM", r.choice(STAGES)), ("IN", ["Second", "Gone"])]))
    if kind == "region":
        return r.choice([(("Shops", "Region"), r.choice(["=", "<>"]), r.choice(["North", "South", None])),
                         (("Shops", "Region"), "IN", ["North", "East"])])
    if kind == "opened":
        day = r.choice(w.shops)["Opened"]
        return (("Shops", "Opened"), r.choice(["=", "<", ">=", "<="]) if day else "=", day and day.isoformat())
    if kind == "shop":
        return (("Shops", "Shop"), r.choice(["=", "<>"]), r.choice(w.shops)["Shop"])
    if kind == "item":
        return (("Sales", "Item"), r.choice(["=", "<>"]), r.choice(["Lamp", "Chair", None]))
    if kind == "size":
        return (("Sales", "Revenue"), r.choice(["<", "<=", ">", ">="]), F(r.randrange(0, 25000), 100))
    if kind == "weekday":
        return (("Calendar", "Weekday"), "IN", ["Saturday", "Sunday"])
    part = r.choice(list(SPANS))
    op = "=" if "of" in part or part in ("Week", "Month", "Quarter") else r.choice(["=", ">=", "<=", "<"])
    return (("Calendar", part), "<=" if part == "Date" and op == "=" else op, w.cal.part(day, part))


def some_case(w, depth, opened):
    """What is inside OPEN UNTIL, or a number over cases like any other."""
    r = w.r
    if depth and r.random() < 0.4:
        a = some_case(w, depth - 1, opened)
        return ("two", r.choice("+-/"), a, some_case(w, 0, opened)) if r.random() < 0.5 else \
            ("where", a, [some_condition(w, False, False, True)])
    what = r.choice(["ROWS", "ROWS", "SUM", "SUM", "MEDIAN", "COUNTUNIQUE", "COUNT", "MAX"] + ["LAST"] * (not opened))
    own = [some_condition(w, False, False, True)] if r.random() < 0.3 else []
    if what == "ROWS":
        return ("agg", "COUNT", "Cases", None, own, None, None)
    return ("agg", what, "Cases", "Stage" if what == "COUNTUNIQUE" else "Cost", own, None, None)


def some_metric(w, depth, dated, tables):
    r = w.r
    if tables == ["Cases"] and (depth == 0 or r.random() < 0.6):
        kind = r.choice(["OPEN", "REACHING", "both", "turned", "plain"])
        x = some_case(w, 1, kind not in ("plain", "REACHING"))
        if kind in ("OPEN", "turned"):
            x = ("OPEN", x)
        if kind != "plain" and kind != "OPEN":
            x = ("REACHING", x)
        return ("OPEN", x) if kind == "both" else x
    if tables != ["Cases"] and (depth == 0 or r.random() < 0.25):
        table = r.choice(tables)
        if table == "Targets":
            return ("agg", r.choice(["SUM", "SUM", "MAX"]), table, "Target", [], None, None)
        if table == "Stock":
            return ("agg", r.choice(["LAST", "LAST", "FIRST"]), table, "Units",
                    [(("Stock", "Units"), ">", F(5))] if r.random() < 0.2 else [], r.choice([None, "Shop"]), None)
        own = [some_condition(w, False, True)] if r.random() < 0.25 else []
        what = r.choice(["SUM"] * 5 + ["AVERAGE", "MIN", "MAX", "COUNT", "COUNTUNIQUE", "MEDIAN", "PERCENTILE", "STDEV", "ROWS"])
        if what == "ROWS":
            return ("agg", "COUNT", table, None, own, None, None)
        if what == "COUNTUNIQUE":
            return ("agg", what, table, r.choice(["Item", "Shop", "Orders"]), own, None, None)
        return ("agg", what, table, r.choice(["Revenue", "Revenue", "Orders", "both"]), own, None,
                r.choice(["0.25", "0.9"]) if what == "PERCENTILE" else None)
    inner = lambda: some_metric(w, depth - 1, dated, tables)
    kind = r.choice(["two", "two", "where", "share", "of"] + ["AT", "AT", "OVER", "OVER"] * dated + ["UP"])
    if kind == "two":
        return ("two", r.choice("+-*/"), inner(), inner() if r.random() < 0.8 else ("number", F(r.randrange(0, 4))))
    if kind == "where":
        return ("where", inner(), [some_condition(w, False, False)])
    if kind == "UP":
        return ("UP", inner(), ("UP", r.choice(tables * 2 + ["Sales"] if tables == ["Cases"] else ["Sales", "Targets", "Stock"])))
    if kind == "AT":
        return ("AT", inner(), r.choice([("AT", "PREVIOUS"), ("AT", 1, "YEAR"), ("AT", 1, "YEAR"), ("AT", 2, "MONTH"),
                                         ("AT", 1, "QUARTER"), ("AT", 3, "WEEK"), ("AT", 10, "DAY")]))
    if kind == "OVER":
        return ("OVER", inner(), r.choice([("OVER", 28, "DAY"), ("OVER", 3, "MONTH"), ("OVER", 2, "WEEK"), ("OVER", "ALL"),
                                           ("OVER", "TO DATE", "YEAR"), ("OVER", "TO DATE", "MONTH")]))
    return (kind, inner(), r.choice(["TOTAL", "Shops"] + ["Stage"] * 2 * (tables == ["Cases"])))


def leaves(x, stepped=False, total=False):
    if x[0] == "agg":
        yield x, stepped, total
    stepped = stepped or x[0] == "OPEN"
    for part in x[1:]:
        if isinstance(part, tuple) and part and part[0] in ("agg", "two", "where", "AT", "OVER", "UP", "of", "share", "number", "OPEN", "REACHING"):
            yield from leaves(part, stepped or x[0] in ("AT", "OVER", "UP"), total or (x[0] == "of" and x[2] == "TOTAL"))
            if x[0] == "share" and x[2] == "TOTAL":
                yield from leaves(part, stepped, True)


def ask(w, metrics, fields, conditions):
    tables = {leaf[2] for x in metrics for leaf, _, _ in leaves(x)}
    opens = lambda x: x[0] == "OPEN" or any(opens(part) for part in x[1:] if isinstance(part, tuple) and part)
    opened = any(map(opens, metrics))
    days = [d for t in tables for d in w.days[t]] + [w.end(t, opened) for t in tables]
    # Whole years around the days of the tables: the periods that an answer can have.
    lowest, highest = w.cal.start(w.cal.start(min(days), "WEEK"), "YEAR"), w.cal.end(w.cal.end(max(days), "WEEK"), "YEAR")
    asking = Asking(w, fields, lowest, highest)
    ends = []
    for x in metrics:
        needed = {leaf[2] for leaf, _, _ in leaves(x)}
        needed = [t for t in needed if w.sure(t)] or needed
        stepped = any(stepped for _, stepped, _ in leaves(x))
        ends.append(min(w.end(t, opens(x)) for t in needed) if stepped else highest)
    keys = []
    spans = [f for f in fields if span(f)]
    if spans:
        d, seen = lowest, set()
        while d < highest:
            seen.add(tuple(w.cal.part(d, f[1]) for f in spans))
            d += ONE
        seen.add(tuple(None for _ in spans))
    else:
        seen = {()}
    others = []
    for f in fields:
        if not span(f):
            days_of = [lowest + timedelta(days=i) for i in range((highest - lowest).days)]
            others.append(set(STAGES) | {"Gone", None} if f == STAGE else
                          {w.cal.part(d, f[1]) for d in days_of} | {None} if f[0] == "Calendar" and opened else {w.get(row, f) for t in tables if f[0] in ("Shops", "Calendar", t) for row in w.tables[t]})
    for period in seen:
        for rest in product(*others):
            p, o = iter(period), iter(rest)
            keys.append([next(p) if span(f) else next(o) for f in fields])
    rows = []
    for key in keys:
        found, seen = [], []
        for x, as_of in zip(metrics, ends):
            at = Around(list(zip(fields, key)), list(conditions), as_of)
            found.append(asking.value(x, at, seen))
        whole = {t for t, dropped, _ in seen if not dropped}
        there = any(n for _, dropped, n in seen if not dropped)
        for t in tables - whole:
            at = Around(list(zip(fields, key)), list(conditions), highest)
            there |= any(True for _ in w.rows(t, at))
        if there or not fields:
            rows.append(key + found)
    order = lambda f, v: (v is None, (STAGES + ["Gone"]).index(v) if f == STAGE and v else WEEKDAYS.index(v) if f[1] == "Weekday" and v and w.cal.week == 0 else
                          (WEEKDAYS.index(v) - w.cal.week) % 7 if f[1] == "Weekday" and v else
                          (MONTHS.index(v) - w.cal.first + 1) % 12 if f[1] == "Month of year" and v else
                          (v.lower() if isinstance(v, str) else v) if v is not None else 0)
    rows.sort(key=lambda row: [order(f, v) for f, v in zip(fields, row)])
    return rows


def plain(v, f=None, w=None):
    if isinstance(v, F):
        return int(v) if v.denominator == 1 else float(v)
    if f == ("Calendar", "Year") and v is not None:
        return add_months(date(v - (w.cal.first != 1), w.cal.first, 1), 0).isoformat()
    return v


def table(w, name, kinds):
    rows = w.tables[name]
    show = lambda v: v.isoformat() if isinstance(v, date) else plain(v)
    return {"name": name, "columns": [{"name": c, "kind": k, "values": [show(r[c]) for r in rows]} for c, k in kinds]}


def main():
    worlds, each = int(sys.argv[1]), int(sys.argv[2])
    r = random.Random(int(sys.argv[3]) if len(sys.argv) > 3 else 1)
    out = []
    for _ in range(worlds):
        w = World(r)
        cases = []
        while len(cases) < each:
            fields = [("Calendar", p) for p in r.sample(list(SPANS) + ["Month", "Year", "Weekday"], r.choice([0, 1, 1, 1, 2]))]
            fields += r.sample([("Shops", "Shop"), ("Shops", "Region"), ("Shops", "Opened")], r.choice([0, 0, 1, 1, 2]))
            tables = r.choice([["Sales"], ["Sales"], ["Sales", "Targets"], ["Stock"], ["Sales", "Targets", "Stock"], ["Cases"], ["Cases"], ["Cases"]])
            if tables == ["Cases"] and r.random() < 0.6:
                fields.append(STAGE)
            if tables == ["Sales"] and r.random() < 0.3:
                fields.append(("Sales", "Item"))
            fields = list(dict.fromkeys(fields))
            r.shuffle(fields)
            conditions = [some_condition(w, True, tables == ["Sales"], tables == ["Cases"]) for _ in range(r.choice([0, 1, 1, 2]))]
            dated = any(map(span, fields)) or any(span(c[0]) for c in conditions)
            dated |= tables == ["Cases"]
            metrics = [some_metric(w, r.choice([0, 1, 2, 3]), dated, tables) for _ in range(r.choice([1, 1, 2]))]
            if ("Calendar", "Date") in fields and len(fields) > 1 and len(w.tables["Sales"]) > 10:
                continue
            rows = ask(w, metrics, fields, conditions)
            total = ask(w, metrics, [], conditions)[0] if len(cases) % 2 else None
            if len(rows) > 60 or (len(rows) < 2 and r.random() < 0.8):
                continue
            question = {"metrics": [{"name": "m%d" % i, "is": text(x)} for i, x in enumerate(metrics)],
                        "by": ["%s[%s]" % f for f in fields], "where": [condition(c) for c in conditions]}
            shown = [[plain(v, f, w) for v, f in zip(row, fields + [None] * 9)] for row in rows]
            cases.append({"question": question, "rows": shown})
            if total is not None:
                question["total"] = True
                cases[-1]["total"] = [plain(v) for v in total]
        out.append({
            "model": ["calendar year:%s week:%s" % (MONTHS[w.cal.first - 1], WEEKDAYS[w.cal.week]),
                      "table Sales from sales date:Date",
                      "link Sales[Shop] -> Shops[Shop]", "link Targets[Shop] -> Shops[Shop]", "link Stock[Shop] -> Shops[Shop]", "link Cases[Shop] -> Shops[Shop]",
                      "table Cases date:Date", "stages Cases[Stage] " + " > ".join('"%s"' % s for s in STAGES)],
            "tables": [table(w, "Shops", [("Shop", "text"), ("Region", "text"), ("Opened", "date")]),
                       table(w, "Sales", [("Date", "date"), ("Shop", "text"), ("Item", "text"), ("Revenue", "decimal"), ("Orders", "number")]),
                       table(w, "Targets", [("Month", "date"), ("Shop", "text"), ("Target", "decimal")]),
                       table(w, "Stock", [("Date", "date"), ("Shop", "text"), ("Units", "number")]),
                       table(w, "Cases", [("Date", "date"), ("Ended", "date"), ("Shop", "text"), ("Stage", "text"), ("Cost", "decimal")])],
            "cases": cases})
    print("[" + ",\n".join(json.dumps(s, separators=(",", ":")) for s in out) + "]")


main()
