//! Asks the metrics engine about real files: `ask <folder> <model>`, where the model is a text file whose tables
//! come from files in the folder. Questions come in as JSON, one on each line, and answers go out the same way.

use std::path::Path;

use canvas_metrics::{Engine, Model, Question};
use canvas_source::{discover, format_of};
use canvas_values::files::SourceFile;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [root, model] = &args[..] else { panic!("ask <folder> <model>") };
    let model = Model::read(&std::fs::read_to_string(model).unwrap()).unwrap();
    let mut engine = Engine::new();
    for table in &model.tables {
        // `shops.xlsx!Shops` is a sheet, and the same way a list in a JSON file.
        let from = table.from.as_deref().expect("a table says where it comes from");
        let (path, sheet) = match from.split_once('!') {
            Some((path, sheet)) => (path, Some(sheet.to_string())),
            None => (from, None),
        };
        let source = SourceFile {
            path: path.into(),
            format: format_of(path).expect("a data file"),
            delimiter: None,
            decimal: None,
            skip: None,
            sheet,
            other: Default::default(),
        };
        let root = Path::new(root);
        let found = discover(root, &source, &[]).unwrap_or_else(|e| panic!("{}", e.why));
        let settled = canvas_tables::settle(&found, &table.name, &model.columns);
        for (name, doubt) in &settled.doubts {
            eprintln!("{}[{name}]: {doubt}", table.name);
        }
        let read = canvas_tables::read(root, &settled.reads, &table.name);
        let loaded = read.unwrap_or_else(|e| panic!("{}", e.why));
        found
            .notes
            .iter()
            .chain(&settled.notes)
            .chain(&loaded.notes)
            .for_each(|note| eprintln!("{note}"));
        engine.set_table(loaded.table).unwrap();
    }
    engine.set_model(model).unwrap();
    engine.wrong_fields().iter().for_each(|problem| eprintln!("{problem}"));
    for line in std::io::stdin().lines() {
        let question: Question = serde_json::from_str(&line.unwrap()).unwrap();
        match engine.ask(&question) {
            Ok(answer) => println!("{}", serde_json::to_string(&answer).unwrap()),
            Err(problem) => println!("{}", serde_json::to_string(&problem).unwrap()),
        }
    }
}
