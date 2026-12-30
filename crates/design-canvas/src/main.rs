//! The design-canvas engine: the shared canvas engine with the modules for designs and boards.

use canvas_engine::{Engine, EngineConfig, Fonts};
use design_canvas::DesignModule;
use design_canvas::kit::Kits;

/// The port tried first for the canvas page.
const DEFAULT_PORT: u16 = 4420;

fn main() -> anyhow::Result<()> {
    // A file somebody brings in is read by this program, started again.
    file_reader::run_if_child();
    // A picture of an artboard is drawn by this program, started again.
    canvas_look::run_if_child();
    serve()
}

#[tokio::main]
async fn serve() -> anyhow::Result<()> {
    let build = option_env!("DESIGN_CANVAS_BUILD").unwrap_or("dev");
    let mut config =
        EngineConfig::from_env("design-canvas", env!("CARGO_PKG_VERSION"), build, DEFAULT_PORT);
    config.instructions = design_canvas::INSTRUCTIONS.to_string();
    if config.web_dir.is_none() {
        // In the plugin, the canvas page sits beside the binary: scripts/../web.
        config.web_dir = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.parent()?.parent().map(|p| p.join("web")))
            .filter(|web| web.join("index.html").is_file());
    }
    let kits = Kits::from_env(&config);
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() == Some("hook") {
        // Run by hooks/hooks.json.
        let event = args.next().unwrap_or_default();
        let (root, state, web) = (&config.root, &config.state_dir, config.web_dir.as_deref());
        std::process::exit(design_canvas::hooks::main(&event, root, state, web, &kits));
    }
    let module = DesignModule::new(config.root.clone(), config.state_dir.clone(), kits)
        .with_page(config.web_dir.clone());
    let engine = Engine::new(config, module.modules(), Fonts::new())?;
    canvas_engine::run(engine).await
}
