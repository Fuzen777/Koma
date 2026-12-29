//! Whether typing `koma` in a terminal runs Koma's command-line tool, and how to put it first on
//! the user's PATH. Pure path logic only: reading and writing the Windows environment is the
//! caller's job.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The command agents and terminals type.
pub const CLI_COMMAND: &str = "koma";

/// The command-line tool itself.
pub const CLI_PROGRAM: &str = "Koma-CLI.exe";

/// What `koma` runs, beside [`CLI_PROGRAM`], which it starts. Up to 0.3.10 it was the tool itself.
pub const CLI_LAUNCHER: &str = "koma.exe";

/// Extensions tried when `PATHEXT` is unset, as Windows does.
const DEFAULT_PATHEXT: &str = ".COM;.EXE;.BAT;.CMD";

/// What `koma` currently runs in a new terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum CliPathState {
    /// Koma's own command-line tool.
    Cli,
    /// The Koma desktop app (Windows ignores case, so `Koma.exe` answers to `koma`).
    App,
    /// Some other program.
    Other,
    /// Nothing on PATH answers to `koma`.
    Missing,
    /// The command-line tool is not installed next to the app, so it cannot be added.
    CliNotFound,
}

/// What `koma` resolves to, and the folder that would fix it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CliPathStatus {
    pub state: CliPathState,
    /// The program `koma` runs today, if any.
    pub resolved: Option<String>,
    /// The folder holding Koma's command-line tool, if found.
    pub cli_folder: Option<String>,
}

/// Splits a `;`-separated PATH into its non-empty entries, without surrounding quotes.
pub fn split_path(path: &str) -> Vec<String> {
    path.split(';')
        .map(|entry| entry.trim().trim_matches('"').to_string())
        .filter(|entry| !entry.is_empty())
        .collect()
}

/// Expands `%NAME%` references with `lookup`, leaving unknown ones as they are.
pub fn expand_env_refs(value: &str, lookup: impl Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) if end > 0 => {
                let name = &after[..end];
                match lookup(name) {
                    Some(expanded) => out.push_str(&expanded),
                    None => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            _ => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Finds what a terminal runs for `command`: each PATH folder in order, each `PATHEXT`
/// extension in order, as `cmd.exe` does.
pub fn resolve_on_path(
    command: &str,
    path_dirs: &[String],
    pathext: Option<&str>,
    exists: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
    let extensions = split_path(pathext.unwrap_or(DEFAULT_PATHEXT));
    path_dirs.iter().find_map(|dir| {
        extensions
            .iter()
            .map(|ext| Path::new(dir).join(format!("{command}{}", ext.to_ascii_lowercase())))
            .find(|candidate| exists(candidate))
    })
}

/// Compares Windows paths: case-insensitive, either slash, no trailing separator.
pub fn same_path(a: &Path, b: &Path) -> bool {
    normalize(&a.to_string_lossy()) == normalize(&b.to_string_lossy())
}

fn normalize(path: &str) -> String {
    path.replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

/// Names what `resolved` is, given the command-line tool's launcher and the running app.
pub fn classify(
    resolved: Option<&Path>,
    cli_launcher: Option<&Path>,
    app_exe: &Path,
) -> CliPathState {
    match (resolved, cli_launcher) {
        (_, None) => CliPathState::CliNotFound,
        (None, Some(_)) => CliPathState::Missing,
        (Some(found), Some(cli)) if same_path(found, cli) => CliPathState::Cli,
        (Some(found), Some(_)) if same_path(found, app_exe) => CliPathState::App,
        (Some(_), Some(_)) => CliPathState::Other,
    }
}

/// The user PATH with `cli_folder` first, without any other copy of it or of `app_folder`.
/// Other entries keep their order and their unexpanded `%NAME%` form.
pub fn user_path_with_cli_first(
    raw_user_path: &str,
    cli_folder: &Path,
    app_folder: &Path,
) -> String {
    let cli_text = cli_folder.to_string_lossy().to_string();
    let kept = split_path(raw_user_path).into_iter().filter(|entry| {
        let entry_path = Path::new(entry);
        !same_path(entry_path, cli_folder) && !same_path(entry_path, app_folder)
    });
    std::iter::once(cli_text)
        .chain(kept)
        .collect::<Vec<_>>()
        .join(";")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_known_references_and_keeps_unknown_ones() {
        let lookup = |name: &str| {
            (name.eq_ignore_ascii_case("USERPROFILE")).then(|| "C:\\Users\\A".to_string())
        };
        assert_eq!(
            expand_env_refs("%USERPROFILE%\\bin;%NOPE%\\x;50%", lookup),
            "C:\\Users\\A\\bin;%NOPE%\\x;50%"
        );
    }

    #[test]
    fn resolves_the_first_folder_that_has_the_command() {
        let dirs = split_path("D:\\Apps\\Koma;D:\\Apps\\Koma\\cli");
        // Windows ignores case, so the app's Koma.exe answers to `koma.exe`.
        let existing = ["d:\\apps\\koma\\koma.exe", "d:\\apps\\koma\\cli\\koma.exe"];
        let exists = |p: &Path| existing.contains(&normalize(&p.to_string_lossy()).as_str());
        let found = resolve_on_path(CLI_COMMAND, &dirs, Some(".COM;.EXE"), exists);
        assert!(same_path(
            found.as_deref().unwrap(),
            Path::new("D:\\Apps\\Koma\\koma.exe")
        ));
    }

    #[test]
    fn classifies_what_koma_runs() {
        let app = Path::new("D:\\Apps\\Koma\\Koma.exe");
        let cli = Path::new("D:\\Apps\\Koma\\cli\\koma.exe");
        assert_eq!(
            classify(Some(Path::new("d:/apps/koma/koma.exe")), Some(cli), app),
            CliPathState::App
        );
        assert_eq!(classify(Some(cli), Some(cli), app), CliPathState::Cli);
        assert_eq!(
            classify(Some(Path::new("C:\\x\\koma.exe")), Some(cli), app),
            CliPathState::Other
        );
        assert_eq!(classify(None, Some(cli), app), CliPathState::Missing);
        assert_eq!(classify(None, None, app), CliPathState::CliNotFound);
    }

    #[test]
    fn puts_the_cli_first_and_drops_the_app_folder() {
        let updated = user_path_with_cli_first(
            "%USERPROFILE%\\bin;D:\\Apps\\Koma\\;C:\\Tools;d:\\apps\\koma\\cli",
            Path::new("D:\\Apps\\Koma\\cli"),
            Path::new("D:\\Apps\\Koma"),
        );
        assert_eq!(updated, "D:\\Apps\\Koma\\cli;%USERPROFILE%\\bin;C:\\Tools");
    }
}
