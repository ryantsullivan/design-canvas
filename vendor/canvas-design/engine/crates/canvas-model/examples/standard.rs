//! `standard export shop.model` prints the model as a file of the open standard, and `standard import shop.yaml` prints
//! such a file as a model. What did not come along is said on the error output.

use canvas_model::{ModelFile, standard};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [way, path] = &args[..] else { panic!("standard export|import <file>") };
    let text = std::fs::read_to_string(path).unwrap();
    let notes = if way == "export" {
        let done = ModelFile::read(&text).export("model", &[]).unwrap();
        println!("{:#}", done.document);
        done.notes
    } else {
        let done = standard::import(&text).unwrap();
        print!("{}", done.file.text());
        done.notes
    };
    notes.iter().for_each(|note| eprintln!("{}", note.message));
}
