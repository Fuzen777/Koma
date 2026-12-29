//! Compares versions of Koma's command-line tool: the one a session runs, and the one installed.
//! An update puts a new file in place while agents' `koma mcp` sessions keep running the old one.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

const VERSION_TIMEOUT: Duration = Duration::from_secs(5);
/// An outdated session says so again only after this long, to keep its other replies short.
const NOTICE_INTERVAL: Duration = Duration::from_secs(600);

/// Whether the installed command line matches the app, and which sessions still run an older one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CliHealth {
    pub app_version: String,
    /// `None` when there is no command line beside the app, or it can't say its version.
    pub cli_version: Option<String>,
    /// Agents' sessions running a command line that an update has replaced.
    pub outdated_sessions: u32,
}

/// The version `cli_exe` reports, or `None` when it can't be run or takes too long.
pub fn read_cli_version(cli_exe: &Path) -> Option<String> {
    let mut command = Command::new(cli_exe);
    command
        .arg("version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn().ok()?;
    let started = Instant::now();
    while child.try_wait().ok()?.is_none() {
        if started.elapsed() >= VERSION_TIMEOUT {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    let output = child.wait_with_output().ok()?;
    parse_version_line(&String::from_utf8_lossy(&output.stdout))
}

/// Reads `Koma 1.2.3`.
fn parse_version_line(output: &str) -> Option<String> {
    let version = output.trim().strip_prefix("Koma ")?.trim();
    let is_version = version.split('.').count() == 3
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-+".contains(c));
    is_version.then(|| version.to_string())
}

type FileStamp = (Option<SystemTime>, u64);

fn file_stamp(path: &Path) -> Option<FileStamp> {
    let meta = path.metadata().ok()?;
    meta.is_file().then(|| (meta.modified().ok(), meta.len()))
}

/// Tells a long-running session when another version was installed where it started from.
pub struct SessionVersionWatch {
    /// Where the program was at the start; an update renames the running file away from here.
    installed_path: PathBuf,
    checked: Option<FileStamp>,
    own_version: String,
    newer_version: Option<String>,
    last_notice: Option<Instant>,
}

impl SessionVersionWatch {
    pub fn new(installed_path: PathBuf, own_version: &str) -> Self {
        Self {
            checked: file_stamp(&installed_path),
            installed_path,
            own_version: own_version.to_string(),
            newer_version: None,
            last_notice: None,
        }
    }

    /// What to tell the agent now, if this session is outdated and hasn't said so lately.
    pub fn notice(&mut self) -> Option<String> {
        self.notice_with(read_cli_version)
    }

    fn notice_with(&mut self, read_version: impl Fn(&Path) -> Option<String>) -> Option<String> {
        // The program is only asked again once its file changes.
        if let Some(stamp) = file_stamp(&self.installed_path)
            && self.checked != Some(stamp)
        {
            self.newer_version =
                read_version(&self.installed_path).filter(|version| *version != self.own_version);
            self.checked = Some(stamp);
        }
        let installed = self.newer_version.as_ref()?;
        if self
            .last_notice
            .is_some_and(|last| last.elapsed() < NOTICE_INTERVAL)
        {
            return None;
        }
        self.last_notice = Some(Instant::now());
        Some(format!(
            "This session runs Koma {}, but Koma {installed} is now installed. Finish what you're doing, then tell the user to restart this session so it uses the new version.",
            self.own_version
        ))
    }
}

/// Adds a notice to a tool's reply as a text item of its own, leaving any other response as it is.
pub fn add_notice_to_reply(response_line: &str, notice: &str) -> Option<String> {
    let mut response: Value = serde_json::from_str(response_line).ok()?;
    response
        .get_mut("result")?
        .get_mut("content")?
        .as_array_mut()?
        .push(json!({ "type": "text", "text": notice }));
    serde_json::to_string(&response).ok()
}

/// Whether a response is a tool's reply, the only kind that can carry a notice.
pub fn is_tool_reply(response_line: &str) -> bool {
    serde_json::from_str::<Value>(response_line)
        .is_ok_and(|response| response["result"]["content"].is_array())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn reads_only_komas_version_line() {
        assert_eq!(
            parse_version_line("Koma 0.3.8\r\n").as_deref(),
            Some("0.3.8")
        );
        for other in [
            "",
            "Koma",
            "Koma is great",
            "Other 1.2.3",
            "{\"version\":\"1.2.3\"}",
        ] {
            assert_eq!(parse_version_line(other), None, "{other}");
        }
        assert_eq!(read_cli_version(Path::new("no-such-program.exe")), None);
    }

    #[test]
    fn a_session_says_once_that_another_version_was_installed() {
        let temp = tempfile::tempdir().unwrap();
        let program = temp.path().join("koma.exe");
        fs::write(&program, "old").unwrap();
        let mut watch = SessionVersionWatch::new(program.clone(), "0.3.7");
        let never = |_: &Path| -> Option<String> { panic!("asked without a change") };
        assert_eq!(watch.notice_with(never), None);

        // Moved aside, with nothing in its place yet.
        fs::rename(&program, temp.path().join("koma.exe.1.old")).unwrap();
        assert_eq!(watch.notice_with(never), None);

        // The same version again is no reason to restart.
        fs::write(&program, "same version").unwrap();
        assert_eq!(watch.notice_with(|_| Some("0.3.7".to_string())), None);

        fs::write(&program, "a newer version").unwrap();
        let notice = watch.notice_with(|_| Some("0.3.8".to_string())).unwrap();
        assert!(notice.contains("0.3.7") && notice.contains("0.3.8"));
        assert_eq!(watch.notice_with(never), None);
    }

    #[test]
    fn notices_are_added_to_tool_replies_only() {
        let reply = r#"{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"{}"}],"isError":false}}"#;
        assert!(is_tool_reply(reply));
        let with_notice: Value =
            serde_json::from_str(&add_notice_to_reply(reply, "Restart").unwrap()).unwrap();
        assert_eq!(with_notice["result"]["content"][0]["text"], "{}");
        assert_eq!(with_notice["result"]["content"][1]["text"], "Restart");

        let list = r#"{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}"#;
        assert!(!is_tool_reply(list));
        assert_eq!(add_notice_to_reply(list, "Restart"), None);
    }
}
