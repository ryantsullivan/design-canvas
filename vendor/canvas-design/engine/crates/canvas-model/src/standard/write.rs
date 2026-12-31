//! A formula in the SQL of the standard, or why there is none.
//!
//! The two languages differ in what nothing is. In SQL, nothing plus 5 is nothing, and a comparison with nothing is
//! neither true nor false. Here nothing plus 5 is 5, and every condition is true or not. The SQL says it in full where
//! that makes a difference, so that another tool gets the same number.

use std::collections::{HashMap, HashSet};

use canvas_metrics::{
    Aggregate, Blank, Expr, FieldName, Function, Kind, Metric, Number, Op, write_day,
};

use super::ident;

type Sql = Result<String, String>;

/// By table and field in small letters.
pub(super) type Kinds = HashMap<(String, String), Kind>;

pub(super) struct Writer<'a> {
    /// By their names in small letters. None of them is made of itself.
    pub metrics: &'a HashMap<String, &'a Metric>,
    pub inputs: HashSet<String>,
    pub kinds: &'a Kinds,
    /// The fields that go by an order of their own.
    pub stages: HashSet<(String, String)>,
    /// Those that the model works out from others.
    pub worked_out: HashSet<(String, String)>,
    /// Inside an aggregate that takes only rows where all parts of a sum are there.
    pub both: bool,
    /// Counts of rows. The standard has `COUNT(*)` only inside a table, so they become metrics of it: table, name, SQL.
    pub counts: Vec<(String, String, String)>,
    /// Names of fields that the tables have already, as `table.field` in small letters.
    pub taken: HashSet<String>,
}

/// What stands around a part of a formula.
#[derive(Clone, Default)]
struct Around {
    /// What `WHERE` says about all of it.
    conditions: Vec<Expr>,
    /// The table, when this is about one row of it and not a number of many.
    row: Option<String>,
    /// Inside a table, its fields stand without its name.
    bare: bool,
}

pub(super) fn key(field: &FieldName) -> (String, String) {
    (field.table.to_lowercase(), field.field.to_lowercase())
}

fn string(text: &str) -> String {
    format!("'{}'", text.replace('\'', "''"))
}

/// Brackets around what is more than one thing.
fn held(sql: String) -> String {
    let (mut depth, mut quote) = (0, None);
    let one = sql.bytes().all(|b| {
        match (quote, b) {
            (Some(end), b) if b == end => quote = None,
            (Some(_), _) => {}
            (None, b'\'' | b'"') => quote = Some(b),
            (None, b'(') => depth += 1,
            (None, b')') => depth -= 1,
            (None, b) => return depth > 0 || b.is_ascii_alphanumeric() || b == b'_' || b == b'.',
        }
        true
    });
    if one { sql } else { format!("({sql})") }
}

impl Writer<'_> {
    /// The parts of a sum, and whether each is taken away.
    fn terms<'x>(&self, x: &'x Expr, minus: bool, out: &mut Vec<(bool, &'x Expr)>) {
        match x {
            Expr::Two(op @ (Op::Add | Op::Sub), a, b) if !self.stays(*op, a, b) => {
                self.terms(a, minus, out);
                self.terms(b, minus != (*op == Op::Sub), out);
            }
            Expr::Minus(x) => self.terms(x, !minus, out),
            x => out.push((minus, x)),
        }
    }

    /// Whether a sum has no answer when one side is blank, as in SQL.
    fn stays(&self, op: Op, a: &Expr, b: &Expr) -> bool {
        self.both || Blank::stays(op, self.when_blank(a), self.when_blank(b))
    }

    fn when_blank(&self, x: &Expr) -> Blank {
        match x {
            Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) | Expr::Date(_) => Blank::Never,
            Expr::Field(_) => Blank::Nothing,
            Expr::Aggregate { what, .. } => Blank::of(*what),
            Expr::Name(name) => {
                let metric = self.metrics.get(&name.to_lowercase());
                metric.map_or(Blank::Unknown, |m| self.when_blank(&m.is))
            }
            Expr::Minus(x) | Expr::Where(x, _) => self.when_blank(x),
            Expr::Two(op, a, b) => Blank::two(*op, self.when_blank(a), self.when_blank(b)),
            Expr::Call(function, args) => {
                let args: Vec<Blank> = args.iter().map(|x| self.when_blank(x)).collect();
                Blank::call(*function, &args)
            }
            _ => Blank::Unknown,
        }
    }

    /// Fields with stages go by their order, and SQL would go by the alphabet.
    fn no_stages(&self, x: &Expr) -> Result<(), String> {
        match x {
            Expr::Field(field) if self.stages.contains(&key(field)) => {
                Err("the standard has no order of stages".to_string())
            }
            _ => Ok(()),
        }
    }

    pub fn metric(&mut self, x: &Expr) -> Sql {
        self.value(x, &Around::default())
    }

    fn value(&mut self, x: &Expr, around: &Around) -> Sql {
        let no = |why: &str| Err(why.to_string());
        Ok(match x {
            Expr::Number(n) => n.to_string(),
            Expr::Text(text) => string(text),
            Expr::Bool(yes) => if *yes { "TRUE" } else { "FALSE" }.to_string(),
            Expr::Date(day) => format!("DATE '{}'", write_day(*day)),
            Expr::Field(field) => return self.field(field, around),
            Expr::Name(name) => {
                if self.inputs.contains(&name.to_lowercase()) {
                    return Err(format!("a reader can move {name}, which no other tool knows"));
                }
                let Some(metric) = self.metrics.get(&name.to_lowercase()).copied() else {
                    return Err(format!("the metric {name} is not there or cannot be read"));
                };
                self.value(&metric.is, around)?
            }
            Expr::Aggregate { what, of, part, by, filter } => {
                let ends = matches!(what, Aggregate::Last | Aggregate::First);
                let own = |filter: &Expr| self.has_metric(filter);
                if !ends && !by.is_empty() || filter.as_deref().is_some_and(own) {
                    return no("the standard has no metric of what each of something has");
                }
                return self.aggregate(*what, of, *part, filter.as_deref(), around);
            }
            Expr::Two(Op::Add | Op::Sub, ..) | Expr::Minus(_) => return self.sum(x, around),
            Expr::Two(op @ (Op::Mul | Op::Div), a, b) => {
                let a = held(self.value(a, around)?);
                format!("{a} {} {}", op.word(), held(self.value(b, around)?))
            }
            Expr::Call(function, args) => match function {
                Function::Abs => format!("ABS({})", self.value(&args[0], around)?),
                Function::Hour | Function::Seconds | Function::Day => {
                    return no("the standard does not take times apart");
                }
                Function::Round => {
                    let places = match args.get(1) {
                        Some(places) => self.value(places, around)?,
                        None => "0".to_string(),
                    };
                    format!("ROUND({}, {places})", self.value(&args[0], around)?)
                }
                Function::IfBlank => {
                    let first = self.value(&args[0], around)?;
                    format!("COALESCE({first}, {})", self.value(&args[1], around)?)
                }
                Function::If => {
                    let when = self.truth(&args[0], true, around)?;
                    let yes = self.value(&args[1], around)?;
                    match args.get(2) {
                        Some(no) => {
                            let no = self.value(no, around)?;
                            format!("CASE WHEN {when} THEN {yes} ELSE {no} END")
                        }
                        None => format!("CASE WHEN {when} THEN {yes} END"),
                    }
                }
            },
            Expr::Where(x, condition) => {
                let mut around = around.clone();
                around.conditions.push((**condition).clone());
                return self.value(x, &around);
            }
            Expr::Month(_) => return no("the standard has no months of a calendar"),
            Expr::At(..) => return no("the standard has no earlier periods"),
            Expr::Over(..) => return no("the standard has no running windows"),
            Expr::Reaching(..) => return no("the standard has no order of stages"),
            Expr::OpenUntil(..) => {
                return no("the standard does not count what is open at the end of a day");
            }
            Expr::UpTo(..) => return no("the standard cannot stop at the last day of a table"),
            Expr::Of(..) | Expr::ShareOf(..) => return no("the standard has no share of a whole"),
            _ => return no("the standard has no number that is a condition"),
        })
    }

    fn field(&self, field: &FieldName, around: &Around) -> Sql {
        if field.table.eq_ignore_ascii_case("Calendar") {
            return Err("the standard has no calendar".to_string());
        }
        if self.worked_out.contains(&key(field)) {
            return Err(format!("the model works out {field} from other fields"));
        }
        match &around.row {
            Some(table) if *table != field.table.to_lowercase() => {
                Err("the standard filters an aggregate only by fields of its own table".to_string())
            }
            Some(_) if around.bare => Ok(ident(&field.field)),
            Some(_) => Ok(format!("{}.{}", ident(&field.table), ident(&field.field))),
            None => Err("a field stands outside an aggregate".to_string()),
        }
    }

    /// Whether this can be nothing.
    fn can_be_blank(&self, x: &Expr) -> bool {
        match x {
            Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) | Expr::Date(_) => false,
            Expr::Aggregate { what: Aggregate::Count | Aggregate::CountUnique, .. } => false,
            Expr::Name(name) => {
                self.metrics.get(&name.to_lowercase()).is_none_or(|m| self.can_be_blank(&m.is))
            }
            Expr::Call(Function::IfBlank, args) => self.can_be_blank(&args[1]),
            Expr::Call(Function::If, args) => {
                args.len() < 3 || self.can_be_blank(&args[1]) || self.can_be_blank(&args[2])
            }
            Expr::Call(_, args) => self.can_be_blank(&args[0]),
            Expr::Minus(x) | Expr::Where(x, _) => self.can_be_blank(x),
            Expr::Two(op @ (Op::Add | Op::Sub), a, b) => {
                let (blank, other) = (self.can_be_blank(a), self.can_be_blank(b));
                if self.stays(*op, a, b) { blank || other } else { blank && other }
            }
            Expr::Two(Op::Mul | Op::Div, a, b) => self.can_be_blank(a) || self.can_be_blank(b),
            _ => true,
        }
    }

    /// Whether a condition is about a metric, and not about a row.
    fn has_metric(&self, x: &Expr) -> bool {
        crate::names::uses(x).iter().any(|name| self.metrics.contains_key(name))
            || crate::names::adds_up(x)
    }

    fn kind(&self, x: &Expr) -> Option<Kind> {
        match x {
            Expr::Date(_) => Some(Kind::Date),
            Expr::Field(field) => self.kinds.get(&key(field)).copied(),
            _ => None,
        }
    }

    /// Nothing added to an amount changes nothing, and nothing added to nothing is nothing.
    fn sum(&mut self, x: &Expr, around: &Around) -> Sql {
        if let Expr::Two(op, a, b) = x
            && self.stays(*op, a, b)
        {
            if [a, b].iter().any(|x| matches!(self.kind(x), Some(Kind::Date | Kind::DateTime))) {
                return Err("it counts the days between two dates".to_string());
            }
            let (a, b) = (held(self.value(a, around)?), held(self.value(b, around)?));
            return Ok(format!("{a} {} {b}", op.word()));
        }
        let mut all = Vec::new();
        self.terms(x, false, &mut all);
        if all.iter().any(|(_, x)| matches!(self.kind(x), Some(Kind::Date | Kind::DateTime))) {
            return Err("it counts the days between two dates".to_string());
        }
        let mut parts = Vec::new();
        for (minus, x) in &all {
            parts.push((*minus, self.can_be_blank(x), held(self.value(x, around)?)));
        }
        if let [(minus, _, sql)] = &parts[..] {
            return Ok(if *minus { format!("-{sql}") } else { sql.clone() });
        }
        let mut out = String::new();
        for (i, (minus, blank, sql)) in parts.iter().enumerate() {
            out += match (i, minus) {
                (0, true) => "-",
                (0, false) => "",
                (_, true) => " - ",
                (_, false) => " + ",
            };
            out += &if *blank { format!("COALESCE({sql}, 0)") } else { sql.clone() };
        }
        if parts.iter().any(|(_, blank, _)| !blank) {
            return Ok(out);
        }
        let any: Vec<&str> = parts.iter().map(|(_, _, sql)| sql.as_str()).collect();
        Ok(format!("CASE WHEN COALESCE({}) IS NOT NULL THEN {out} END", any.join(", ")))
    }

    fn aggregate(
        &mut self,
        what: Aggregate,
        of: &Expr,
        part: Option<Number>,
        filter: Option<&Expr>,
        around: &Around,
    ) -> Sql {
        let rows = match of {
            Expr::Name(table) if what == Aggregate::Count => Some(table),
            _ => None,
        };
        let table = match rows {
            Some(table) => table.to_lowercase(),
            None => {
                let mut tables = crate::names::tables(of);
                tables.sort();
                tables.dedup();
                match tables.len() {
                    1 => tables.remove(0),
                    0 => return Err("it adds up a number that is in no table".to_string()),
                    _ => return Err("it adds up fields of more than one table".to_string()),
                }
            }
        };
        let inside = Around { row: Some(table), bare: rows.is_some(), ..Around::default() };
        let mut conditions = Vec::new();
        for condition in around.conditions.iter().chain(filter) {
            conditions.push(self.truth(condition, true, &inside)?);
        }
        let filter = match conditions.len() {
            0 => String::new(),
            1 => format!(" FILTER (WHERE {})", conditions[0]),
            _ => format!(" FILTER (WHERE ({}))", conditions.join(") AND (")),
        };
        if let Some(table) = rows {
            return Ok(self.count(table, format!("COUNT(*){filter}")));
        }
        let before = std::mem::replace(&mut self.both, Blank::needs_both(what));
        let of = self.value(of, &inside);
        self.both = before;
        let of = of?;
        Ok(match what {
            Aggregate::Sum => format!("SUM({of})"),
            Aggregate::Average => format!("AVG({of})"),
            Aggregate::Min => format!("MIN({of})"),
            Aggregate::Max => format!("MAX({of})"),
            Aggregate::Count => format!("COUNT({of})"),
            Aggregate::CountUnique => format!("COUNT(DISTINCT {of})"),
            Aggregate::Median => format!("MEDIAN({of})"),
            Aggregate::Stdev => format!("STDDEV({of})"),
            Aggregate::Percentile => {
                let part = part.map_or("0.5".to_string(), |part| part.to_string());
                format!("PERCENTILE_CONT({part}) WITHIN GROUP (ORDER BY {of})")
            }
            Aggregate::Last | Aggregate::First => {
                return Err("the standard has no value of a last or first day".to_string());
            }
        } + &filter)
    }

    fn count(&mut self, table: &str, sql: String) -> String {
        let same =
            |(t, _, s): &&(String, String, String)| t.eq_ignore_ascii_case(table) && *s == sql;
        if let Some((_, name, _)) = self.counts.iter().find(same) {
            return format!("AGG({}.{name})", ident(table));
        }
        let names = (1..).map(|n| match n {
            1 => "row_count".to_string(),
            n => format!("row_count_{n}"),
        });
        let free = |name: &String| !self.taken.contains(&format!("{table}.{name}").to_lowercase());
        let name = names.into_iter().find(free).unwrap_or_default();
        self.taken.insert(format!("{table}.{name}").to_lowercase());
        self.counts.push((table.to_string(), name.clone(), sql));
        format!("AGG({}.{name})", ident(table))
    }

    /// One side of a comparison. A time goes by its day when it stands beside a day.
    fn side(&mut self, x: &Expr, other: &Expr, around: &Around) -> Sql {
        let sql = held(self.value(x, around)?);
        let by_day = self.kind(x) == Some(Kind::DateTime) && self.kind(other) == Some(Kind::Date);
        Ok(if by_day { format!("CAST({sql} AS DATE)") } else { sql })
    }

    /// SQL that is true exactly when the condition is as `wanted`. Otherwise it is false or nothing, which a filter
    /// and a CASE take as the same.
    fn truth(&mut self, x: &Expr, wanted: bool, around: &Around) -> Sql {
        let or_blank = |sides: &[(bool, &String)]| -> String {
            let blank = sides.iter().filter(|(blank, _)| *blank);
            blank.map(|(_, sql)| format!(" OR {sql} IS NULL")).collect()
        };
        Ok(match x {
            Expr::Not(x) => return self.truth(x, !wanted, around),
            Expr::Two(op @ (Op::And | Op::Or), a, b) => {
                let a = self.truth(a, wanted, around)?;
                let b = self.truth(b, wanted, around)?;
                format!("({a}) {} ({b})", if (*op == Op::And) == wanted { "AND" } else { "OR" })
            }
            Expr::Two(op @ (Op::Eq | Op::Ne), a, b) => {
                let blank = (self.can_be_blank(a), self.can_be_blank(b));
                let (left, right) = (self.side(a, b, around)?, self.side(b, a, around)?);
                let sign = match ((*op == Op::Eq) == wanted, blank) {
                    (true, (true, true)) => "IS NOT DISTINCT FROM",
                    (true, _) => "=",
                    (false, (false, false)) => "<>",
                    (false, _) => "IS DISTINCT FROM",
                };
                format!("{left} {sign} {right}")
            }
            Expr::Two(op @ (Op::Lt | Op::Le | Op::Gt | Op::Ge), a, b) => {
                self.no_stages(a)?;
                self.no_stages(b)?;
                let (left, right) = (self.side(a, b, around)?, self.side(b, a, around)?);
                if wanted {
                    return Ok(format!("{left} {} {right}", op.word()));
                }
                let other = match op {
                    Op::Lt => ">=",
                    Op::Le => ">",
                    Op::Gt => "<=",
                    _ => "<",
                };
                let sides = [(self.can_be_blank(a), &left), (self.can_be_blank(b), &right)];
                format!("{left} {other} {right}{}", or_blank(&sides))
            }
            Expr::In(x, items) => {
                let mut list = Vec::new();
                for item in items {
                    list.push(self.value(item, around)?);
                }
                let left = self.side(x, &items[0], around)?;
                let list = list.join(", ");
                if wanted {
                    format!("{left} IN ({list})")
                } else {
                    format!("{left} NOT IN ({list}){}", or_blank(&[(self.can_be_blank(x), &left)]))
                }
            }
            Expr::Between(x, from, to) => {
                let two =
                    |op, limit: &Expr| Box::new(Expr::Two(op, x.clone(), Box::new(limit.clone())));
                let both = Expr::Two(Op::And, two(Op::Ge, from), two(Op::Le, to));
                return self.truth(&both, wanted, around);
            }
            Expr::IsBlank(x) => {
                let sql = held(self.value(x, around)?);
                format!("{sql} IS {}NULL", if wanted { "" } else { "NOT " })
            }
            Expr::Contains(of, text) | Expr::StartsWith(of, text) => {
                let Expr::Text(text) = &**text else {
                    return Err("it looks for a text that is not written out".to_string());
                };
                let word = if matches!(x, Expr::Contains(..)) { "CONTAINS" } else { "STARTSWITH" };
                let sql = held(self.value(of, around)?);
                // Upper and lower case are the same here.
                let found = format!("{word}(LOWER({sql}), {})", string(&text.to_lowercase()));
                if wanted { found } else { format!("NOT {found} OR {sql} IS NULL") }
            }
            Expr::Bool(yes) => if *yes == wanted { "TRUE" } else { "FALSE" }.to_string(),
            Expr::Field(_) => {
                let sql = self.value(x, around)?;
                if wanted {
                    format!("{sql} = TRUE")
                } else {
                    format!("{sql} IS DISTINCT FROM TRUE")
                }
            }
            _ => return Err("one of its conditions has no words in the standard".to_string()),
        })
    }
}
