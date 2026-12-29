//! Reads and updates the Windows PATH so `koma` in a terminal runs Koma's command-line tool.
//! The path logic lives in `koma_core::cli_path`; this module only does the Windows I/O.

use std::path::{Path, PathBuf};

use koma_core::cli_path::{
    CLI_COMMAND, CLI_LAUNCHER, CLI_PROGRAM, CliPathStatus, classify, expand_env_refs,
    resolve_on_path, same_path, split_path,
};
use koma_core::cli_version::{CliHealth, read_cli_version};

/// The running app and the command-line tool installed beside it (`cli\Koma-CLI.exe` in an
/// installed or portable copy, or a sibling `Koma-CLI.exe` in a development build).
fn installed_paths() -> Result<(PathBuf, Option<PathBuf>), String> {
    let app_exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let app_dir = app_exe.parent().map(Path::to_path_buf).unwrap_or_default();
    let cli_exe = [app_dir.join("cli"), app_dir]
        .into_iter()
        .map(|folder| folder.join(CLI_PROGRAM))
        .find(|candidate| candidate.is_file());
    Ok((app_exe, cli_exe))
}

/// What `koma` runs in a new terminal, from the PATH stored for new processes (machine, then user).
pub fn status() -> Result<CliPathStatus, String> {
    let (app_exe, cli_exe) = installed_paths()?;
    let lookup = |name: &str| std::env::var(name).ok();
    let combined = format!("{};{}", registry::machine_path()?, registry::user_path()?);
    let dirs = split_path(&expand_env_refs(&combined, lookup));
    let pathext = std::env::var("PATHEXT").ok();
    let resolved = resolve_on_path(CLI_COMMAND, &dirs, pathext.as_deref(), Path::is_file);
    let launcher = cli_exe
        .as_deref()
        .map(|cli| cli.with_file_name(CLI_LAUNCHER))
        .filter(|launcher| launcher.is_file() && !same_path(launcher, &app_exe));
    Ok(CliPathStatus {
        state: classify(resolved.as_deref(), launcher.as_deref(), &app_exe),
        resolved: resolved.map(|path| path.to_string_lossy().to_string()),
        cli_folder: cli_exe
            .as_deref()
            .and_then(Path::parent)
            .map(|dir| dir.to_string_lossy().to_string()),
    })
}

/// Whether the command line beside the app has the app's version, and how many agents' sessions
/// still run one that an update replaced. Koma Dev has no part in either.
pub fn health() -> Result<CliHealth, String> {
    let app_version = env!("CARGO_PKG_VERSION").to_string();
    let cli_exe = if koma_core::config::IS_DEV_BUILD {
        None
    } else {
        installed_paths()?.1
    };
    Ok(CliHealth {
        app_version,
        cli_version: cli_exe.as_deref().and_then(read_cli_version),
        outdated_sessions: cli_exe
            .as_deref()
            .and_then(Path::parent)
            .map_or(0, crate::cli_sessions::count_outdated),
    })
}

/// Puts the command-line tool's folder first in the user PATH, removing the app's folder, then
/// tells Windows so new terminals pick it up.
pub fn add_cli_to_path() -> Result<CliPathStatus, String> {
    if koma_core::config::IS_DEV_BUILD {
        return Err("Koma Dev never goes on PATH: agents keep using Koma.".to_string());
    }
    let (app_exe, cli_exe) = installed_paths()?;
    let cli_folder = cli_exe
        .as_deref()
        .and_then(Path::parent)
        .ok_or("Koma's command-line tool was not found next to the app.")?;
    let app_folder = app_exe.parent().unwrap_or(Path::new(""));
    let updated = koma_core::cli_path::user_path_with_cli_first(
        &registry::user_path()?,
        cli_folder,
        app_folder,
    );
    registry::set_user_path(&updated)?;
    registry::announce_environment_change();
    status()
}

#[cfg(windows)]
mod registry {
    use std::borrow::Cow;

    use windows_sys::Win32::UI::WindowsAndMessaging::{
        HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_SETTINGCHANGE,
    };
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE, RegType};
    use winreg::{RegKey, RegValue};

    const USER_ENVIRONMENT: &str = "Environment";
    const MACHINE_ENVIRONMENT: &str =
        r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment";

    fn read_path(root: winreg::HKEY, subkey: &str) -> Result<String, String> {
        let key = RegKey::predef(root)
            .open_subkey_with_flags(subkey, KEY_READ)
            .map_err(|error| error.to_string())?;
        // A missing value is an empty PATH; REG_EXPAND_SZ comes back unexpanded.
        Ok(key.get_value::<String, _>("Path").unwrap_or_default())
    }

    pub fn machine_path() -> Result<String, String> {
        read_path(HKEY_LOCAL_MACHINE, MACHINE_ENVIRONMENT)
    }

    pub fn user_path() -> Result<String, String> {
        read_path(HKEY_CURRENT_USER, USER_ENVIRONMENT)
    }

    /// Writes the user PATH as REG_EXPAND_SZ so `%NAME%` entries keep expanding.
    pub fn set_user_path(value: &str) -> Result<(), String> {
        let key = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(USER_ENVIRONMENT, KEY_SET_VALUE)
            .map_err(|error| error.to_string())?;
        let bytes: Vec<u8> = value
            .encode_utf16()
            .chain(std::iter::once(0))
            .flat_map(u16::to_le_bytes)
            .collect();
        key.set_raw_value(
            "Path",
            &RegValue {
                bytes: Cow::Owned(bytes),
                vtype: RegType::REG_EXPAND_SZ,
            },
        )
        .map_err(|error| error.to_string())
    }

    /// Tells Explorer and other top-level windows that the environment changed.
    pub fn announce_environment_change() {
        let area: Vec<u16> = "Environment"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let mut result = 0usize;
        // SAFETY: `area` is a NUL-terminated UTF-16 string that outlives the call, and `result`
        // is a valid out pointer. The call only reads them.
        unsafe {
            SendMessageTimeoutW(
                HWND_BROADCAST,
                WM_SETTINGCHANGE,
                0,
                area.as_ptr() as isize,
                SMTO_ABORTIFHUNG,
                5000,
                &mut result,
            );
        }
    }
}

#[cfg(not(windows))]
mod registry {
    const UNSUPPORTED: &str = "Updating PATH is only supported on Windows.";

    pub fn machine_path() -> Result<String, String> {
        Ok(std::env::var("PATH").unwrap_or_default())
    }

    pub fn user_path() -> Result<String, String> {
        Ok(String::new())
    }

    pub fn set_user_path(_value: &str) -> Result<(), String> {
        Err(UNSUPPORTED.to_string())
    }

    pub fn announce_environment_change() {}
}
