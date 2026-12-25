//! Windows startup (`HKCU\...\Run`) registration and `--minimized` launch argument helpers.

use std::path::Path;

use koma_core::config::BuildKind;

pub const MINIMIZED_ARG: &str = "--minimized";
#[cfg(any(windows, test))]
pub const RUN_VALUE_NAME: &str = "Koma";

/// Returns true when `--minimized` is present in command-line arguments after `argv[0]`.
pub fn has_minimized_arg<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .any(|arg| arg.as_ref().eq_ignore_ascii_case(MINIMIZED_ARG))
}

/// Formats the Windows `Run` registry command line for the executable path.
#[cfg(any(windows, test))]
pub fn format_run_command(exe_path: &Path, start_minimized: bool) -> String {
    let quoted = format!("\"{}\"", exe_path.to_string_lossy());
    if start_minimized {
        format!("{quoted} {MINIMIZED_ARG}")
    } else {
        quoted
    }
}

/// Reconciles the current user's Windows startup entry for Koma.
/// Development builds are intentionally skipped so debug binaries never overwrite an installed entry.
pub fn sync_autostart(
    enabled: bool,
    start_minimized: bool,
    build: BuildKind,
) -> Result<(), String> {
    if build == BuildKind::Development {
        return Ok(());
    }
    platform::sync_autostart(enabled, start_minimized)
}

#[cfg(windows)]
mod platform {
    use std::io::ErrorKind;

    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};

    use super::{RUN_VALUE_NAME, format_run_command};

    const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

    pub fn sync_autostart(enabled: bool, start_minimized: bool) -> Result<(), String> {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if enabled {
            let exe_path = std::env::current_exe().map_err(|error| error.to_string())?;
            let command = format_run_command(&exe_path, start_minimized);
            let (key, _disposition) = hkcu
                .create_subkey(RUN_KEY_PATH)
                .map_err(|error| error.to_string())?;
            key.set_value(RUN_VALUE_NAME, &command)
                .map_err(|error| error.to_string())
        } else {
            let key = match hkcu.open_subkey_with_flags(RUN_KEY_PATH, KEY_SET_VALUE) {
                Ok(key) => key,
                Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
                Err(error) => return Err(error.to_string()),
            };
            match key.delete_value(RUN_VALUE_NAME) {
                Ok(()) => Ok(()),
                Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
                Err(error) => Err(error.to_string()),
            }
        }
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn sync_autostart(_enabled: bool, _start_minimized: bool) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    #[test]
    fn detects_minimized_arg_after_executable_name() {
        assert!(!has_minimized_arg(["Koma.exe"]));
        assert!(!has_minimized_arg(["--minimized"]));
        assert!(has_minimized_arg(["Koma.exe", "--minimized"]));
        assert!(has_minimized_arg(["Koma.exe", "--MINIMIZED"]));
        assert!(!has_minimized_arg(["Koma.exe", "--other"]));
    }

    #[test]
    fn formats_run_command_with_quotes_and_optional_flag() {
        let exe = Path::new(r"D:\Apps\Fuzen\Koma\Koma.exe");
        assert_eq!(
            format_run_command(exe, false),
            r#""D:\Apps\Fuzen\Koma\Koma.exe""#
        );
        assert_eq!(
            format_run_command(exe, true),
            r#""D:\Apps\Fuzen\Koma\Koma.exe" --minimized"#
        );

        let spaced = Path::new(r"C:\Program Files\Koma\Koma.exe");
        assert_eq!(
            format_run_command(spaced, true),
            r#""C:\Program Files\Koma\Koma.exe" --minimized"#
        );
    }

    #[test]
    fn skips_registry_changes_in_development_builds() {
        assert!(sync_autostart(true, true, BuildKind::Development).is_ok());
        assert!(sync_autostart(false, false, BuildKind::Development).is_ok());
    }
}
