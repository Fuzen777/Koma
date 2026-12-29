//! Stdio JSON-RPC 2.0 transport loop for `koma mcp`.
//!
//! Only valid JSON-RPC response lines are written to `stdout`. All errors or logs stay on `stderr`.

use std::io::{self, BufRead, Write};
use std::path::Path;

use koma_core::cli_version::{SessionVersionWatch, add_notice_to_reply, is_tool_reply};
use koma_core::engine::Engine;
use koma_core::error::KomaResult;
use koma_core::mcp_core::{McpOptions, handle_json_line_with_options};

/// Runs the blocking line-buffered MCP stdio server with explicit [`McpOptions`].
pub fn run_with_options(engine: &Engine, cwd: &Path, options: McpOptions) -> KomaResult<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut reader = io::BufReader::new(stdin.lock());
    let mut writer = io::BufWriter::new(stdout.lock());
    let mut line = String::new();
    let mut version_watch = std::env::current_exe()
        .ok()
        .map(|path| SessionVersionWatch::new(path, env!("CARGO_PKG_VERSION")));

    loop {
        line.clear();
        let bytes = reader.read_line(&mut line)?;
        if bytes == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(response) = handle_json_line_with_options(engine, cwd, trimmed, options) {
            // Checked for tool replies only: they are what the agent reads.
            let noticed = version_watch
                .as_mut()
                .filter(|_| is_tool_reply(&response))
                .and_then(SessionVersionWatch::notice)
                .and_then(|notice| add_notice_to_reply(&response, &notice));
            let response = noticed.unwrap_or(response);
            writeln!(writer, "{response}")?;
            writer.flush()?;
        }
    }

    Ok(())
}
