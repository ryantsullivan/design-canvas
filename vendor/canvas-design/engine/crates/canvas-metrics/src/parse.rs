//! From text to the parts of a formula. Words are the same in upper and lower case.

use crate::calendar::{Day, Unit, parse_day};
use crate::error::{Code, Problem, Result};
use crate::number::Number;
use crate::syntax::{
    Aggregate, Earlier, Expr, FieldName, Function, Op, Scope, WORDS, Whole, Window,
};

/// How deep brackets go. The stack is small in a page.
const DEEPEST: usize = 64;
/// How many parts a formula has at most, so that a long row of signs stays within the stack too.
const LONGEST: usize = 2_000;

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Token {
    /// A word, and whether it stood in single quotes.
    Word(String, bool),
    Field(String),
    Text(String),
    Number(Number),
    Date(Day),
    Month(Day),
    Sign(&'static str),
    End,
}

pub(crate) struct Tokens {
    text: Vec<char>,
    all: Vec<(Token, usize)>,
    next: usize,
    depth: usize,
    /// Where the last brackets around a formula open and end.
    brackets: (usize, usize),
}

const SIGNS: [&str; 20] = [
    "<->", "<>", "!=", "<=", ">=", "->", "+", "-", "*", "/", "=", "<", ">", "(", ")", ",", ":",
    "%", "!", ".",
];

fn at(message: impl Into<String>, place: usize) -> Problem {
    Problem { at: Some(place), ..Problem::new(Code::Syntax, message) }
}

impl Tokens {
    pub(crate) fn read(text: &str) -> Result<Tokens> {
        let chars: Vec<char> = text.chars().collect();
        let mut all = Vec::new();
        let mut i = 0;
        while i < chars.len() {
            let c = chars[i];
            let start = i;
            if c.is_whitespace() {
                i += 1;
                continue;
            }
            // Up to the closing sign, which is written twice to stand for itself.
            let mut until = |close: char, what: &str| -> Result<String> {
                let mut out = String::new();
                i += 1;
                loop {
                    match chars.get(i) {
                        None => return Err(at(format!("This {what} has no end."), start)),
                        Some(c) if *c == close => {
                            i += 1;
                            if chars.get(i) != Some(&close) {
                                return Ok(out);
                            }
                            out.push(close);
                        }
                        Some(c) => out.push(*c),
                    }
                    i += 1;
                }
            };
            let token = match c {
                '"' => Token::Text(until('"', "text")?),
                '\'' => Token::Word(until('\'', "name")?, true),
                '[' => Token::Field(until(']', "field")?),
                _ if c.is_alphabetic() || c == '_' => {
                    while i < chars.len() && (chars[i].is_alphanumeric() || chars[i] == '_') {
                        i += 1;
                    }
                    Token::Word(chars[start..i].iter().collect(), false)
                }
                _ if c.is_ascii_digit() => {
                    let run: String = chars[i..]
                        .iter()
                        .take_while(|c| c.is_ascii_alphanumeric() || **c == '-' || **c == '.')
                        .collect();
                    if let Some(day) = parse_day(&run) {
                        i += 10;
                        Token::Date(day)
                    } else if let Some(day) =
                        (run.len() == 7).then(|| parse_day(&format!("{run}-01"))).flatten()
                    {
                        i += 7;
                        Token::Month(day)
                    } else {
                        while i < chars.len() && chars[i].is_ascii_digit() {
                            i += 1;
                        }
                        // `4-4-5` keeps its signs, so only a dot goes on.
                        if chars.get(i) == Some(&'.')
                            && chars.get(i + 1).is_some_and(char::is_ascii_digit)
                        {
                            i += 1;
                            while i < chars.len() && chars[i].is_ascii_digit() {
                                i += 1;
                            }
                        }
                        let text: String = chars[start..i].iter().collect();
                        if chars.get(i).is_some_and(|c| c.is_alphabetic()) {
                            return Err(at(format!("“{text}” is followed by a letter."), i));
                        }
                        Token::Number(
                            Number::parse(&text)
                                .ok_or_else(|| at("This number cannot be read.", start))?,
                        )
                    }
                }
                _ => {
                    let sign = SIGNS.iter().find(|sign| {
                        sign.chars().enumerate().all(|(n, c)| chars.get(i + n) == Some(&c))
                    });
                    let Some(sign) = sign else {
                        return Err(at(format!("“{c}” has no meaning here."), start));
                    };
                    i += sign.len();
                    Token::Sign(if *sign == "!=" { "<>" } else { sign })
                }
            };
            all.push((token, start));
            if all.len() > LONGEST {
                return Err(at("This is too long for one metric. Make two of it.", start));
            }
        }
        all.push((Token::End, chars.len()));
        Ok(Tokens { text: chars, all, next: 0, depth: 0, brackets: (0, 0) })
    }

    pub(crate) fn peek(&self) -> &Token {
        &self.all[self.next].0
    }

    fn after(&self) -> &Token {
        &self.all[(self.next + 1).min(self.all.len() - 1)].0
    }

    pub(crate) fn take(&mut self) -> Token {
        let token = self.all[self.next].0.clone();
        if self.next + 1 < self.all.len() {
            self.next += 1;
        }
        token
    }

    /// The next token as it is written.
    pub(crate) fn written(&self) -> String {
        let end = self.all.get(self.next + 1).map_or(self.text.len(), |(_, place)| *place);
        self.text[self.place()..end].iter().collect::<String>().trim().to_string()
    }

    /// A formula up to a sign that compares.
    pub(crate) fn sum_only(&mut self) -> Result<Expr> {
        self.sum()
    }

    fn place(&self) -> usize {
        self.all[self.next].1
    }

    pub(crate) fn wrong<T>(&self, wanted: &str) -> Result<T> {
        let found = match self.peek() {
            Token::Word(word, _) | Token::Field(word) | Token::Text(word) => format!("“{word}”"),
            Token::Number(n) => format!("“{n}”"),
            Token::Date(_) | Token::Month(_) => "a date".to_string(),
            Token::Sign(sign) => format!("“{sign}”"),
            Token::End => "the end".to_string(),
        };
        Err(at(format!("Here {wanted} should come, and not {found}."), self.place()))
    }

    pub(crate) fn sign(&mut self, sign: &str) -> bool {
        let yes = matches!(self.peek(), Token::Sign(s) if *s == sign);
        if yes {
            self.take();
        }
        yes
    }

    pub(crate) fn need_sign(&mut self, sign: &str) -> Result<()> {
        if self.sign(sign) { Ok(()) } else { self.wrong(&format!("“{sign}”")) }
    }

    fn is_word(token: &Token, word: &str) -> bool {
        matches!(token, Token::Word(w, false) if w.eq_ignore_ascii_case(word))
    }

    pub(crate) fn word(&mut self, word: &str) -> bool {
        let yes = Self::is_word(self.peek(), word);
        if yes {
            self.take();
        }
        yes
    }

    /// Whether a field comes, as in `Sales[Revenue]`.
    pub(crate) fn at_field(&self) -> bool {
        matches!((self.peek(), self.after()), (Token::Word(..), Token::Field(_)))
    }

    /// The word that a line begins with. A metric can be called so too: `stages = …`.
    pub(crate) fn begins(&mut self, word: &str) -> bool {
        *self.after() != Token::Sign("=") && self.word(word)
    }

    pub(crate) fn need_word(&mut self, word: &str) -> Result<()> {
        if self.word(word) { Ok(()) } else { self.wrong(word) }
    }

    pub(crate) fn end(&self) -> Result<()> {
        if *self.peek() == Token::End { Ok(()) } else { self.wrong("nothing more") }
    }

    /// A name, but not one of the language's own words.
    pub(crate) fn name(&mut self, wanted: &str) -> Result<String> {
        match self.peek() {
            Token::Word(word, quoted)
                if *quoted
                    || matches!(self.after(), Token::Field(_))
                    || !WORDS.iter().any(|w| w.eq_ignore_ascii_case(word)) =>
            {
                let word = word.clone();
                self.take();
                Ok(word)
            }
            Token::Word(word, _) => {
                let message = format!(
                    "Here {wanted} should come. “{word}” is a word of the language, so it cannot be a name."
                );
                Err(at(message, self.place()))
            }
            _ => self.wrong(wanted),
        }
    }

    pub(crate) fn field(&mut self) -> Result<FieldName> {
        let table = self.name("a field such as Sales[Revenue]")?;
        match self.take_field() {
            Some(field) => Ok(FieldName { table, field }),
            None => self.wrong("a field in square brackets"),
        }
    }

    pub(crate) fn take_field(&mut self) -> Option<String> {
        let Token::Field(field) = self.peek() else { return None };
        let field = field.clone();
        self.take();
        Some(field)
    }

    /// `DAY`, `DAYS`.
    fn unit(&mut self) -> Option<Unit> {
        let Token::Word(word, false) = self.peek() else { return None };
        let word = word.to_ascii_uppercase();
        let one = word.strip_suffix('S').unwrap_or(&word);
        let unit = Unit::ALL.iter().find(|(name, _)| *name == one)?.1;
        self.take();
        Some(unit)
    }

    /// A whole number of units, from 1.
    fn count(&mut self) -> Result<Option<i32>> {
        let Token::Number(n) = *self.peek() else { return Ok(None) };
        match n {
            Number::Exact { digits: digits @ 1..=10_000, scale: 0 } => {
                self.take();
                Ok(Some(digits as i32))
            }
            _ => self.wrong("a whole number from 1 to 10000"),
        }
    }

    /// A whole formula, or a condition.
    pub(crate) fn expr(&mut self) -> Result<Expr> {
        let (first, start) = (self.next, self.place());
        let x = self.or()?;
        let whole = self.brackets == (first, self.next);
        if self.word("BY") {
            return Ok(Expr::By(Box::new(x), self.field()?));
        }
        if !self.word("WHERE") {
            return Ok(x);
        }
        if !whole && matches!(x, Expr::Two(..) | Expr::Minus(_) | Expr::Not(_)) {
            let message = "WHERE could mean all of this or only its last part. Put brackets around what it is for.";
            return Err(at(message, start));
        }
        Ok(Expr::Where(Box::new(x), Box::new(self.or()?)))
    }

    fn or(&mut self) -> Result<Expr> {
        self.depth += 1;
        if self.depth > DEEPEST {
            return Err(at("The brackets go too deep. Make two metrics of it.", self.place()));
        }
        let mut x = self.and()?;
        while self.word("OR") {
            x = Expr::Two(Op::Or, Box::new(x), Box::new(self.and()?));
        }
        self.depth -= 1;
        Ok(x)
    }

    fn and(&mut self) -> Result<Expr> {
        let mut x = self.not()?;
        while self.word("AND") {
            x = Expr::Two(Op::And, Box::new(x), Box::new(self.not()?));
        }
        Ok(x)
    }

    fn not(&mut self) -> Result<Expr> {
        let mut times = 0;
        while self.word("NOT") {
            times += 1;
        }
        let x = self.comparison()?;
        // Two of them cancel each other out.
        Ok(if times % 2 == 1 { Expr::Not(Box::new(x)) } else { x })
    }

    fn comparison(&mut self) -> Result<Expr> {
        let x = self.sum()?;
        let op = match self.peek() {
            Token::Sign("=") => Op::Eq,
            Token::Sign("<>") => Op::Ne,
            Token::Sign("<") => Op::Lt,
            Token::Sign("<=") => Op::Le,
            Token::Sign(">") => Op::Gt,
            Token::Sign(">=") => Op::Ge,
            _ => return self.condition(x),
        };
        self.take();
        Ok(Expr::Two(op, Box::new(x), Box::new(self.sum()?)))
    }

    fn condition(&mut self, x: Expr) -> Result<Expr> {
        let not = Self::is_word(self.peek(), "NOT");
        if not {
            self.take();
        }
        let x = Box::new(x);
        let found = if self.word("IN") {
            self.need_sign("(")?;
            let mut items = vec![self.literal()?];
            while self.sign(",") {
                items.push(self.literal()?);
            }
            self.need_sign(")")?;
            Expr::In(x, items)
        } else if self.word("BETWEEN") {
            let from = Box::new(self.sum()?);
            self.need_word("AND")?;
            Expr::Between(x, from, Box::new(self.sum()?))
        } else if self.word("CONTAINS") {
            Expr::Contains(x, Box::new(self.sum()?))
        } else if self.word("STARTS") {
            self.need_word("WITH")?;
            Expr::StartsWith(x, Box::new(self.sum()?))
        } else if !not && self.word("IS") {
            let not = self.word("NOT");
            self.need_word("BLANK")?;
            let blank = Expr::IsBlank(x);
            return Ok(if not { Expr::Not(Box::new(blank)) } else { blank });
        } else if not {
            return self.wrong("IN, BETWEEN, CONTAINS or STARTS WITH");
        } else {
            return Ok(*x);
        };
        Ok(if not { Expr::Not(Box::new(found)) } else { found })
    }

    fn sum(&mut self) -> Result<Expr> {
        let mut x = self.product()?;
        loop {
            let op = match self.peek() {
                Token::Sign("+") => Op::Add,
                Token::Sign("-") => Op::Sub,
                _ => return Ok(x),
            };
            self.take();
            x = Expr::Two(op, Box::new(x), Box::new(self.product()?));
        }
    }

    fn product(&mut self) -> Result<Expr> {
        let mut x = self.minus()?;
        loop {
            let op = match self.peek() {
                Token::Sign("*") => Op::Mul,
                Token::Sign("/") => Op::Div,
                _ => return Ok(x),
            };
            self.take();
            x = Expr::Two(op, Box::new(x), Box::new(self.minus()?));
        }
    }

    fn minus(&mut self) -> Result<Expr> {
        let mut times = 0;
        while self.sign("-") {
            times += 1;
        }
        let x = self.postfix()?;
        Ok(match x {
            x if times % 2 == 0 => x,
            Expr::Number(n) => Expr::Number(n.neg()),
            x => Expr::Minus(Box::new(x)),
        })
    }

    fn postfix(&mut self) -> Result<Expr> {
        let mut x = self.atom()?;
        loop {
            x = if self.word("AT") {
                Expr::At(Box::new(x), self.earlier()?)
            } else if self.word("OVER") {
                Expr::Over(Box::new(x), self.window()?)
            } else if self.word("UP") {
                self.need_word("TO")?;
                Expr::UpTo(Box::new(x), self.name("the name of a table")?)
            } else if self.word("REACHING") {
                Expr::Reaching(Box::new(x), self.field()?)
            } else if self.word("OPEN") {
                self.need_word("UNTIL")?;
                Expr::OpenUntil(Box::new(x), self.field()?)
            } else if self.word("OF") {
                Expr::Of(Box::new(x), self.whole()?)
            } else if self.word("SHARE") {
                self.need_word("OF")?;
                Expr::ShareOf(Box::new(x), self.whole()?)
            } else {
                return Ok(x);
            };
        }
    }

    fn earlier(&mut self) -> Result<Earlier> {
        const WANTED: &str = "LAST YEAR, 3 MONTHS AGO or PREVIOUS PERIOD";
        if self.word("PREVIOUS") {
            self.need_word("PERIOD")?;
            return Ok(Earlier::Previous);
        }
        if self.word("LAST") {
            return match self.unit() {
                Some(unit) => Ok(Earlier::Ago { n: 1, unit }),
                None => self.wrong("DAY, WEEK, MONTH, QUARTER or YEAR"),
            };
        }
        let Some(n) = self.count()? else { return self.wrong(WANTED) };
        let Some(unit) = self.unit() else { return self.wrong("DAYS, WEEKS, MONTHS or YEARS") };
        self.need_word("AGO")?;
        Ok(Earlier::Ago { n, unit })
    }

    fn window(&mut self) -> Result<Window> {
        let window = if self.word("LAST") {
            let Some(n) = self.count()? else { return self.wrong("a number, as in LAST 28 DAYS") };
            let Some(unit) = self.unit() else {
                return self.wrong("DAYS, WEEKS, MONTHS or YEARS");
            };
            return Ok(Window::Last { n, unit });
        } else if self.word("ALL") {
            Window::AllToDate
        } else if let Some(unit) = self.unit() {
            Window::ToDate { unit }
        } else {
            return self.wrong("LAST 28 DAYS, YEAR TO DATE or ALL TO DATE");
        };
        self.need_word("TO")?;
        self.need_word("DATE")?;
        Ok(window)
    }

    fn whole(&mut self) -> Result<Whole> {
        if self.word("TOTAL") {
            return Ok(Whole::Total);
        }
        if !self.word("ALL") {
            return self.wrong("ALL and a field, or TOTAL");
        }
        if !self.sign("(") {
            return Ok(Whole::All(vec![self.scope()?]));
        }
        let mut scopes = vec![self.scope()?];
        while self.sign(",") {
            scopes.push(self.scope()?);
        }
        self.need_sign(")")?;
        Ok(Whole::All(scopes))
    }

    fn scope(&mut self) -> Result<Scope> {
        let table = self.name("a field or a table")?;
        Ok(match self.take_field() {
            Some(field) => Scope::Field(FieldName { table, field }),
            None => Scope::Table(table),
        })
    }

    /// A value that is written out.
    pub(crate) fn literal(&mut self) -> Result<Expr> {
        let x = self.minus()?;
        match x {
            Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) | Expr::Date(_) | Expr::Month(_) => {
                Ok(x)
            }
            _ => Err(at(
                "Only values can stand in this list, such as \"North\" or 12.",
                self.place(),
            )),
        }
    }

    fn atom(&mut self) -> Result<Expr> {
        match self.peek().clone() {
            Token::Number(n) => {
                self.take();
                let hundredth = Number::exact(1, 2);
                Ok(Expr::Number(if self.sign("%") { n.mul(hundredth) } else { n }))
            }
            Token::Text(text) => {
                self.take();
                Ok(Expr::Text(text))
            }
            Token::Date(day) => {
                self.take();
                Ok(Expr::Date(day))
            }
            Token::Month(day) => {
                self.take();
                Ok(Expr::Month(day))
            }
            Token::Sign("(") => {
                let open = self.next;
                self.take();
                let x = self.expr()?;
                self.need_sign(")")?;
                self.brackets = (open, self.next);
                Ok(x)
            }
            Token::Word(word, false) if *self.after() == Token::Sign("(") => {
                let upper = word.to_ascii_uppercase();
                let upper = if upper == "AVG" { "AVERAGE" } else { &upper };
                if let Some((_, what)) = Aggregate::ALL.iter().find(|(name, _)| *name == upper) {
                    self.take();
                    self.take();
                    return self.aggregate(*what);
                }
                if let Some((_, what)) = Function::ALL.iter().find(|(name, _)| *name == upper) {
                    self.take();
                    self.take();
                    return self.call(*what);
                }
                Err(at(format!("There is no function {upper}."), self.place()))
            }
            Token::Word(word, false) if word.eq_ignore_ascii_case("TRUE") => {
                self.take();
                Ok(Expr::Bool(true))
            }
            Token::Word(word, false) if word.eq_ignore_ascii_case("FALSE") => {
                self.take();
                Ok(Expr::Bool(false))
            }
            Token::Word(..) => {
                let name = self.name("a metric, a field or a number")?;
                Ok(match self.take_field() {
                    Some(field) => Expr::Field(FieldName { table: name, field }),
                    None => Expr::Name(name),
                })
            }
            _ => self.wrong("a metric, a field or a number"),
        }
    }

    fn aggregate(&mut self, what: Aggregate) -> Result<Expr> {
        let of = Box::new(self.or()?);
        let mut part = None;
        if what == Aggregate::Percentile {
            self.need_sign(",")?;
            let place = self.place();
            part = match self.literal()? {
                Expr::Number(n)
                    if n.compare(Number::ZERO).is_ge() && n.compare(Number::whole(1)).is_le() =>
                {
                    Some(n)
                }
                _ => return Err(at("The percentile goes from 0 to 1, or from 0% to 100%.", place)),
            };
        }
        let mut by = Vec::new();
        if self.word("BY") {
            by.push(self.field()?);
            while self.sign(",") {
                by.push(self.field()?);
            }
        }
        let filter = if self.word("WHERE") { Some(Box::new(self.or()?)) } else { None };
        if filter.is_some() && by.is_empty() && Self::is_word(self.peek(), "BY") {
            let message = "BY stands before WHERE, as in AVERAGE(revenue BY Orders[Customer] WHERE orders > 1).";
            return Err(at(message, self.place()));
        }
        self.need_sign(")")?;
        Ok(Expr::Aggregate { what, of, part, by, filter })
    }

    fn call(&mut self, function: Function) -> Result<Expr> {
        let place = self.place();
        let mut args = vec![self.expr()?];
        while self.sign(",") {
            args.push(self.expr()?);
        }
        self.need_sign(")")?;
        check_call(function, &args).map_err(|p| Problem { at: Some(place), ..p })?;
        Ok(Expr::Call(function, args))
    }
}

pub(crate) fn check_call(function: Function, args: &[Expr]) -> Result<()> {
    let (fits, wanted) = match function {
        Function::If => (matches!(args.len(), 2 | 3), "IF(condition, value, other value)"),
        Function::Round => (
            matches!(args, [_] | [_, Expr::Number(Number::Exact { digits: 0..=9, scale: 0 })]),
            "ROUND(number, 2), with 0 to 9 decimals",
        ),
        Function::Abs => (args.len() == 1, "ABS(number)"),
        Function::IfBlank => (args.len() == 2, "IFBLANK(value, other value)"),
        Function::Hour => (args.len() == 1, "HOUR(time)"),
        Function::Seconds => (matches!(args.len(), 1 | 2), "SECONDS(time) or SECONDS(from, to)"),
        Function::Day => (args.len() == 1, "DAY(date with a time)"),
    };
    if fits {
        Ok(())
    } else {
        Err(Problem::new(Code::Syntax, format!("This function is written {wanted}.")))
    }
}

/// A formula, or a condition.
pub fn expr(text: &str) -> Result<Expr> {
    let mut tokens = Tokens::read(text)?;
    let x = tokens.expr()?;
    tokens.end()?;
    Ok(x)
}

/// One field, such as `Sales[Revenue]`.
pub fn field(text: &str) -> Result<FieldName> {
    let mut tokens = Tokens::read(text)?;
    let field = tokens.field()?;
    tokens.end()?;
    Ok(field)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn same(text: &str) {
        let x = expr(text).unwrap_or_else(|p| panic!("{text}: {p}"));
        assert_eq!(x.to_string(), text);
        let json = serde_json::to_string(&x).unwrap();
        assert_eq!(serde_json::from_str::<Expr>(&json).unwrap(), x, "{json}");
    }

    #[test]
    fn what_is_written_reads_back() {
        for text in [
            "SUM(Sales[Revenue])",
            "revenue - target",
            "revenue / SUM(Sales[Orders])",
            "COUNT(Orders WHERE Orders[Amount] > 500)",
            "revenue AT LAST YEAR",
            "revenue AT 3 MONTHS AGO",
            "revenue AT PREVIOUS PERIOD",
            "revenue OVER LAST 28 DAYS",
            "revenue OVER YEAR TO DATE AT LAST YEAR",
            "revenue OVER ALL TO DATE",
            "target UP TO Sales AT LAST YEAR",
            "a - target UP TO 'Our sales'",
            "COUNT(People) REACHING People[Reached] SHARE OF ALL People[Reached]",
            "(a + b) OPEN UNTIL 'Our tickets'[Closed on] AT LAST YEAR",
            "reaching - open",
            "revenue SHARE OF ALL Shops[Shop]",
            "revenue SHARE OF TOTAL",
            "(a - b) WHERE T[x] = 1",
            "((a + b) WHERE T[x] = 1) - c",
            "revenue OF ALL (Shops, 'Our things'[Kind of [thing]]])",
            "LAST(Stock[Units] BY Stock[Shop] WHERE Stock[Units] > 0)",
            "PERCENTILE(Orders[Amount], 0.9)",
            "PERCENTILE(revenue, 0.9 BY Orders[Customer] WHERE orders > 1)",
            "AVERAGE(revenue / orders BY Orders[Customer], Orders[Shop]) AT LAST YEAR",
            "orders > 1 AND NOT revenue IS BLANK BY 'Our orders'[Customer]",
            "revenue WHERE Shops[Region] = \"North\" AND NOT (Shops[Shop] = \"A\" OR Shops[Shop] IS BLANK)",
            "(revenue - target) / target",
            "a - (b - c) * -d",
            "(a WHERE T[x] IN (1, -2.5, \"say \"\"yes\"\"\")) / b",
            "IF(revenue > 0, revenue / target, 0)",
            "a WHERE Calendar[Month] BETWEEN 2026-01 AND 2026-06-30",
            "a WHERE T[Name] STARTS WITH \"Old\" OR T[Name] CONTAINS \"mill\"",
        ] {
            same(text);
        }
    }

    #[test]
    fn other_spellings() {
        let one = |text: &str| expr(text).unwrap().to_string();
        assert_eq!(one("sum( Sales[x] )*5%"), "SUM(Sales[x]) * 0.05");
        assert_eq!(one("avg(Sales[x]) at last year"), "AVERAGE(Sales[x]) AT LAST YEAR");
        assert_eq!(one("a where not T[x] != 2"), "a WHERE NOT T[x] <> 2");
        assert_eq!(one("a where T[x] not in (1)"), "a WHERE NOT T[x] IN (1)");
        assert_eq!(one("((a))"), "a");
        assert_eq!(one("a over last 1 year"), "a OVER LAST 1 YEAR");
    }

    #[test]
    fn what_could_mean_two_things_is_refused() {
        for (text, words) in [
            ("a - b WHERE T[x] = 1", "Put brackets around"),
            ("(a) - (b) WHERE T[x] = 1", "Put brackets around"),
            ("SUM(Sales[x]", "“)” should come"),
            ("a AT LAST", "DAY, WEEK, MONTH, QUARTER or YEAR"),
            ("SUMX(a)", "There is no function SUMX."),
            ("5x", "followed by a letter"),
            ("a = \"b", "This text has no end."),
            ("PERCENTILE(T[x], 90)", "from 0 to 1"),
            ("IF(a)", "IF(condition"),
            ("a b", "nothing more"),
        ] {
            let problem = expr(text).unwrap_err();
            assert!(problem.message.contains(words), "{text}: {problem}");
        }
        let deep = format!("{}1{}", "(".repeat(500), ")".repeat(500));
        assert!(expr(&deep).unwrap_err().message.contains("too deep"));
        let long = vec!["1"; 5000].join("+");
        assert!(expr(&long).unwrap_err().message.contains("too long"));
    }
}
