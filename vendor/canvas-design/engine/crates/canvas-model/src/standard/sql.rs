//! Reads the SQL that the standard writes its formulas in. Only what a formula can have: no queries.

use canvas_metrics::{Day, Number, parse_day};

#[derive(Clone, Debug, PartialEq)]
pub(super) enum Sql {
    Number(Number),
    Text(String),
    Bool(bool),
    Date(Day),
    Null,
    /// The parts of a name with dots, without their quotes.
    Name(Vec<String>),
    Minus(Box<Sql>),
    /// `+ - * /` and what else stands between two values.
    Two(String, Box<Sql>, Box<Sql>),
    Not(Box<Sql>),
    And(Box<Sql>, Box<Sql>),
    Or(Box<Sql>, Box<Sql>),
    /// `= <> < <= > >=`
    Compare(String, Box<Sql>, Box<Sql>),
    /// `IS DISTINCT FROM`
    Differs(Box<Sql>, Box<Sql>),
    In(Box<Sql>, Vec<Sql>),
    Between(Box<Sql>, Box<Sql>, Box<Sql>),
    Like(Box<Sql>, Box<Sql>, bool),
    IsNull(Box<Sql>),
    /// `CASE`, with `NULL` where there is no `ELSE`.
    Case(Vec<(Sql, Sql)>, Box<Sql>),
    Call(Call),
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Call {
    /// In capitals.
    pub name: String,
    pub args: Vec<Sql>,
    /// `COUNT(*)`
    pub star: bool,
    pub distinct: bool,
    pub filter: Option<Box<Sql>>,
    /// `WITHIN GROUP (ORDER BY …)`
    pub within: Option<Box<Sql>>,
}

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Word(String),
    Quoted(String),
    Text(String),
    Number(String),
    Sign(&'static str),
}

const SIGNS: [&str; 17] =
    ["<>", "!=", "<=", ">=", "||", "::", "+", "-", "*", "/", "%", "=", "<", ">", "(", ")", ","];

fn tokens(text: &str) -> Result<Vec<Token>, String> {
    let mut out = Vec::new();
    let mut rest = text.trim_start();
    while let Some(first) = rest.chars().next() {
        let run = |also: &str, rest: &str| {
            rest.find(|c: char| !c.is_alphanumeric() && !also.contains(c)).unwrap_or(rest.len())
        };
        let end;
        if first == '\'' || first == '"' {
            let mut text = String::new();
            let mut letters = rest.char_indices().skip(1).peekable();
            let mut found = None;
            while let Some((i, c)) = letters.next() {
                if c != first {
                    text.push(c);
                } else if letters.next_if(|(_, next)| *next == first).is_some() {
                    text.push(first);
                } else {
                    found = Some(i + 1);
                    break;
                }
            }
            end = found.ok_or("a quote has no end")?;
            out.push(if first == '"' { Token::Quoted(text) } else { Token::Text(text) });
        } else if first.is_ascii_digit() {
            end = run(".", rest);
            out.push(Token::Number(rest[..end].to_string()));
        } else if first.is_alphabetic() || first == '_' {
            end = run("_", rest);
            out.push(Token::Word(rest[..end].to_string()));
        } else if first == '.' {
            end = 1;
            out.push(Token::Sign("."));
        } else if rest.starts_with("--") || rest.starts_with("/*") {
            return Err("it has a comment in it".to_string());
        } else {
            let sign = SIGNS.iter().find(|sign| rest.starts_with(**sign));
            let sign = *sign.ok_or_else(|| format!("“{first}” has no meaning in it"))?;
            end = sign.len();
            out.push(Token::Sign(if sign == "!=" { "<>" } else { sign }));
        }
        rest = rest[end..].trim_start();
    }
    if out.len() > 2_000 {
        return Err("it is too long".to_string());
    }
    Ok(out)
}

struct Parser {
    all: Vec<Token>,
    next: usize,
    depth: usize,
}

type Read = Result<Sql, String>;

pub(super) fn read(text: &str) -> Read {
    let mut p = Parser { all: tokens(text)?, next: 0, depth: 0 };
    let sql = p.or()?;
    match p.peek() {
        None => Ok(sql),
        Some(Token::Word(word)) if word.eq_ignore_ascii_case("OVER") => {
            Err("it goes over the rows of an answer, as a running total or a rank does".to_string())
        }
        Some(token) => Err(format!("“{}” cannot be read in it", shown(token))),
    }
}

fn shown(token: &Token) -> &str {
    match token {
        Token::Word(t) | Token::Quoted(t) | Token::Text(t) | Token::Number(t) => t,
        Token::Sign(sign) => sign,
    }
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.all.get(self.next)
    }

    fn sign(&mut self, wanted: &str) -> bool {
        let yes = matches!(self.peek(), Some(Token::Sign(sign)) if *sign == wanted);
        self.next += usize::from(yes);
        yes
    }

    fn is_word(&self, ahead: usize, wanted: &str) -> bool {
        let token = self.all.get(self.next + ahead);
        matches!(token, Some(Token::Word(word)) if word.eq_ignore_ascii_case(wanted))
    }

    fn word(&mut self, wanted: &str) -> bool {
        let yes = self.is_word(0, wanted);
        self.next += usize::from(yes);
        yes
    }

    fn need(&mut self, found: bool, wanted: &str) -> Result<(), String> {
        if found { Ok(()) } else { Err(format!("“{wanted}” is missing in it")) }
    }

    fn need_sign(&mut self, sign: &str) -> Result<(), String> {
        let found = self.sign(sign);
        self.need(found, sign)
    }

    fn need_word(&mut self, word: &str) -> Result<(), String> {
        let found = self.word(word);
        self.need(found, word)
    }

    fn or(&mut self) -> Read {
        self.depth += 1;
        if self.depth > 60 {
            return Err("its brackets go too deep".to_string());
        }
        let mut x = self.and()?;
        while self.word("OR") {
            x = Sql::Or(Box::new(x), Box::new(self.and()?));
        }
        self.depth -= 1;
        Ok(x)
    }

    fn and(&mut self) -> Read {
        let mut x = self.not()?;
        while self.word("AND") {
            x = Sql::And(Box::new(x), Box::new(self.not()?));
        }
        Ok(x)
    }

    fn not(&mut self) -> Read {
        let mut times = 0;
        while self.word("NOT") {
            times += 1;
        }
        let x = self.comparison()?;
        Ok(if times % 2 == 1 { Sql::Not(Box::new(x)) } else { x })
    }

    fn comparison(&mut self) -> Read {
        let mut x = self.sum()?;
        loop {
            let own = Box::new(x.clone());
            for sign in ["=", "<>", "<=", ">=", "<", ">"] {
                if self.sign(sign) {
                    return Ok(Sql::Compare(sign.to_string(), own, Box::new(self.sum()?)));
                }
            }
            if self.word("IS") {
                let not = self.word("NOT");
                let found = if self.word("NULL") {
                    Sql::IsNull(own)
                } else if self.word("DISTINCT") {
                    self.need_word("FROM")?;
                    Sql::Differs(own, Box::new(self.sum()?))
                } else {
                    return Err("“IS” stands before something unknown in it".to_string());
                };
                x = if not { Sql::Not(Box::new(found)) } else { found };
                continue;
            }
            let not = self.is_word(0, "NOT")
                && ["IN", "BETWEEN", "LIKE", "ILIKE"].iter().any(|word| self.is_word(1, word));
            self.next += usize::from(not);
            let found = if self.word("IN") {
                self.need_sign("(")?;
                Sql::In(own, self.list()?)
            } else if self.word("BETWEEN") {
                let from = Box::new(self.sum()?);
                self.need_word("AND")?;
                Sql::Between(own, from, Box::new(self.sum()?))
            } else if self.word("LIKE") {
                Sql::Like(own, Box::new(self.sum()?), false)
            } else if self.word("ILIKE") {
                Sql::Like(own, Box::new(self.sum()?), true)
            } else {
                return Ok(x);
            };
            x = if not { Sql::Not(Box::new(found)) } else { found };
        }
    }

    fn sum(&mut self) -> Read {
        self.row_of(&["+", "-", "||"], Self::product)
    }

    fn product(&mut self) -> Read {
        self.row_of(&["*", "/", "%"], Self::one)
    }

    fn row_of(&mut self, signs: &[&str], next: fn(&mut Self) -> Read) -> Read {
        let mut x = next(self)?;
        while let Some(sign) = signs.iter().find(|sign| self.sign(sign)) {
            x = Sql::Two(sign.to_string(), Box::new(x), Box::new(next(self)?));
        }
        Ok(x)
    }

    /// Up to the closing bracket.
    fn list(&mut self) -> Result<Vec<Sql>, String> {
        let mut out = vec![self.or()?];
        while self.sign(",") {
            out.push(self.or()?);
        }
        self.need_sign(")")?;
        Ok(out)
    }

    fn one(&mut self) -> Read {
        let mut minus = false;
        loop {
            if self.sign("-") {
                minus = !minus;
            } else if !self.sign("+") {
                break;
            }
        }
        let x = self.atom()?;
        if self.sign("::") {
            return Err("it has a “::”, which only some databases know".to_string());
        }
        Ok(if minus { Sql::Minus(Box::new(x)) } else { x })
    }

    fn atom(&mut self) -> Read {
        let Some(token) = self.peek().cloned() else {
            return Err("it ends too early".to_string());
        };
        self.next += 1;
        match token {
            Token::Number(text) => Number::parse(&text)
                .map(Sql::Number)
                .ok_or_else(|| format!("“{text}” is not a number")),
            Token::Text(text) => Ok(Sql::Text(text)),
            Token::Sign("(") => {
                let x = self.or()?;
                self.need_sign(")")?;
                Ok(x)
            }
            Token::Quoted(name) => self.name(name),
            Token::Word(word) => self.word_or_call(word),
            Token::Sign(sign) => Err(format!("“{sign}” cannot stand where it is")),
        }
    }

    fn name(&mut self, first: String) -> Read {
        let mut parts = vec![first];
        while self.sign(".") {
            match self.peek().cloned() {
                Some(Token::Word(part) | Token::Quoted(part)) => parts.push(part),
                _ => return Err("a name ends with a dot".to_string()),
            }
            self.next += 1;
        }
        Ok(Sql::Name(parts))
    }

    fn word_or_call(&mut self, word: String) -> Read {
        let upper = word.to_ascii_uppercase();
        match (upper.as_str(), self.peek()) {
            ("DATE", Some(Token::Text(text))) => {
                let day = parse_day(text).ok_or_else(|| format!("“{text}” is not a date"))?;
                self.next += 1;
                return Ok(Sql::Date(day));
            }
            ("CASE", _) => return self.case(),
            ("TRUE", _) => return Ok(Sql::Bool(true)),
            ("FALSE", _) => return Ok(Sql::Bool(false)),
            ("NULL", _) => return Ok(Sql::Null),
            _ => {}
        }
        if !self.sign("(") {
            return self.name(word);
        }
        if upper == "CAST" || upper == "TRY_CAST" {
            return self.cast();
        }
        let mut call = Call { name: upper, ..Call::default() };
        if self.sign("*") {
            call.star = true;
            self.need_sign(")")?;
        } else if !self.sign(")") {
            call.distinct = self.word("DISTINCT");
            call.args = self.list()?;
        }
        if self.word("WITHIN") {
            self.need_word("GROUP")?;
            self.need_sign("(")?;
            self.need_word("ORDER")?;
            self.need_word("BY")?;
            call.within = Some(Box::new(self.sum()?));
            if self.word("DESC") {
                return Err("its percentile counts from the highest down".to_string());
            }
            self.word("ASC");
            self.need_sign(")")?;
        }
        if self.is_word(0, "FILTER") {
            self.next += 1;
            self.need_sign("(")?;
            self.need_word("WHERE")?;
            call.filter = Some(Box::new(self.or()?));
            self.need_sign(")")?;
        }
        if self.is_word(0, "OVER") {
            let why = "it goes over the rows of an answer, as a running total or a rank does";
            return Err(why.to_string());
        }
        Ok(Sql::Call(call))
    }

    /// Only a day out of a text or of a time. Any other change of type is a call that nobody knows here.
    fn cast(&mut self) -> Read {
        let x = self.or()?;
        self.need_word("AS")?;
        let Some(Token::Word(to)) = self.peek().cloned() else {
            return Err("“AS” stands before something unknown in it".to_string());
        };
        self.next += 1;
        self.need_sign(")")?;
        match (&x, to.to_ascii_uppercase().as_str()) {
            (Sql::Text(text), "DATE") => {
                parse_day(text).map(Sql::Date).ok_or_else(|| format!("“{text}” is not a date"))
            }
            (_, "DATE") => {
                Ok(Sql::Call(Call { name: "TO_DAY".into(), args: vec![x], ..Call::default() }))
            }
            _ => Err(format!("it turns a value into {to}")),
        }
    }

    fn case(&mut self) -> Read {
        let of = if self.is_word(0, "WHEN") { None } else { Some(self.or()?) };
        let mut whens = Vec::new();
        while self.word("WHEN") {
            let when = self.or()?;
            let when = match &of {
                Some(of) => Sql::Compare("=".into(), Box::new(of.clone()), Box::new(when)),
                None => when,
            };
            self.need_word("THEN")?;
            whens.push((when, self.or()?));
        }
        let or_else = if self.word("ELSE") { self.or()? } else { Sql::Null };
        self.need_word("END")?;
        if whens.is_empty() {
            return Err("“WHEN” is missing in it".to_string());
        }
        Ok(Sql::Case(whens, Box::new(or_else)))
    }
}
