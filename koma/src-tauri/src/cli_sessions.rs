//! Finds agents' `koma mcp` sessions that still run a command line an update has replaced.
//!
//! Windows can't overwrite a running program, so an update renames it to `Koma-CLI.exe….old` beside
//! the new one, and the sessions already open keep running from that name. So does the `koma.exe` that starts it, which was
//! the command line itself up to 0.3.10.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use koma_core::cli_path::{CLI_LAUNCHER, CLI_PROGRAM};

/// Whether `file_name` is a command line an update moved aside.
fn is_replaced_cli(file_name: &str) -> bool {
    let name = file_name.to_ascii_lowercase();
    [CLI_PROGRAM, CLI_LAUNCHER]
        .iter()
        .any(|program| name.starts_with(&program.to_ascii_lowercase()))
        && name.ends_with(".old")
}

/// How many sessions run a replaced command line from `cli_folder`. One that `koma` started is two programs, counted once.
pub fn count_outdated(cli_folder: &Path) -> u32 {
    let is_outdated = |path: &Path| {
        path.file_name()
            .and_then(|name| name.to_str())
            .is_some_and(is_replaced_cli)
            && path
                .parent()
                .is_some_and(|folder| koma_core::cli_path::same_path(folder, cli_folder))
    };
    let outdated: Vec<_> = processes::running_programs()
        .into_iter()
        .filter(|program| is_outdated(&program.path))
        .collect();
    let ids: HashSet<u32> = outdated.iter().map(|program| program.id).collect();
    let count = outdated
        .iter()
        .filter(|program| !ids.contains(&program.parent_id))
        .count();
    u32::try_from(count).unwrap_or(u32::MAX)
}

struct RunningProgram {
    id: u32,
    parent_id: u32,
    path: PathBuf,
}

#[cfg(windows)]
mod processes {
    use std::path::PathBuf;

    use super::RunningProgram;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        QueryFullProcessImageNameW,
    };

    struct OwnedHandle(HANDLE);

    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            // SAFETY: the handle is valid and closed only here.
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    /// Where a process's program is now, its current name included when it was renamed.
    fn program_path(process_id: u32) -> Option<PathBuf> {
        // SAFETY: plain calls; the buffer is valid for the length given, which Windows updates.
        unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id);
            if process.is_null() {
                return None;
            }
            let process = OwnedHandle(process);
            let mut buffer = [0u16; 1024];
            let mut length = buffer.len() as u32;
            let found = QueryFullProcessImageNameW(
                process.0,
                PROCESS_NAME_WIN32,
                buffer.as_mut_ptr(),
                &mut length,
            );
            (found != 0)
                .then(|| PathBuf::from(String::from_utf16_lossy(&buffer[..length as usize])))
        }
    }

    /// The programs of every process this user may look at.
    pub fn running_programs() -> Vec<RunningProgram> {
        let mut programs = Vec::new();
        // SAFETY: `entry` has its size set as the calls require and outlives them.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return programs;
            }
            let snapshot = OwnedHandle(snapshot);
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            let mut more = Process32FirstW(snapshot.0, &mut entry) != 0;
            while more {
                programs.extend(
                    program_path(entry.th32ProcessID).map(|path| RunningProgram {
                        id: entry.th32ProcessID,
                        parent_id: entry.th32ParentProcessID,
                        path,
                    }),
                );
                more = Process32NextW(snapshot.0, &mut entry) != 0;
            }
        }
        programs
    }
}

#[cfg(not(windows))]
mod processes {
    pub fn running_programs() -> Vec<super::RunningProgram> {
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_moved_command_lines_count_as_replaced() {
        for name in [
            "koma.exe.old",
            "koma.exe.1.old",
            "Koma.EXE.12.OLD",
            "Koma-CLI.exe.1.old",
        ] {
            assert!(is_replaced_cli(name), "{name}");
        }
        for name in ["koma.exe", "Koma-CLI.exe", "koma.old.txt", "other.exe.old"] {
            assert!(!is_replaced_cli(name), "{name}");
        }
    }

    /// Windows reports a running program under its new name once it is renamed.
    #[cfg(windows)]
    #[test]
    fn a_running_program_counts_once_it_is_renamed() {
        use std::process::{Command, Stdio};

        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("cli");
        std::fs::create_dir(&folder).unwrap();
        let program = folder.join("koma.exe");
        let system = std::env::var("SystemRoot").unwrap();
        std::fs::copy(Path::new(&system).join("System32/PING.EXE"), &program).unwrap();
        let mut session = Command::new(&program)
            .args(["-n", "60", "127.0.0.1"])
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let before = count_outdated(&folder);
        std::fs::rename(&program, folder.join("koma.exe.1.old")).unwrap();
        let after = count_outdated(&folder);
        let elsewhere = count_outdated(temp.path());
        session.kill().unwrap();
        session.wait().unwrap();
        assert_eq!((before, after, elsewhere), (0, 1, 0));
    }
}
