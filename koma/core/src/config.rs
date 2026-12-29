//! Application data folder resolution isolating development/test state from installed releases
//! and keeping `Koma.exe` and `cli\Koma-CLI.exe` pointed at the same `.meta.json`-resolved folder.

use std::env;
use std::path::{Path, PathBuf};

use crate::error::{KomaError, KomaResult};

pub const DATA_DIR_ENV: &str = "KOMA_DATA_DIR";
pub const APP_IDENTIFIER: &str = "io.github.fuzen777.koma";
pub const DEV_APP_IDENTIFIER: &str = "io.github.fuzen777.koma.dev";
/// The only folder Koma Dev opens projects from, inside its data folder.
pub const DEV_PROJECTS_DIR_NAME: &str = "Projects";
/// Where development runs kept their data before Koma Dev was an app of its own.
const OLD_DEV_DATA_DIR_NAME: &str = "Koma Dev";

/// Whether this is Koma Dev, which runs beside the daily app on copies of its boards. Every debug build is, and so is an
/// optimized one compiled with `FUZEN_CHANNEL=dev`. The same rule as `tauri_plugin_fuzen_dev::is_dev_build!`, which the
/// command line can't use without the whole of Tauri.
pub const IS_DEV_BUILD: bool = cfg!(debug_assertions)
    || match option_env!("FUZEN_CHANNEL") {
        Some(channel) => matches!(channel.as_bytes(), b"dev"),
        None => false,
    };

/// What Koma Dev is limited to, so work in progress never reaches a real board.
#[derive(Debug, Clone)]
pub struct DevSandbox {
    /// Projects anywhere else are refused.
    pub folders: Vec<PathBuf>,
    pub is_test: bool,
}

impl DevSandbox {
    /// `<data folder>\Projects`. A run with `KOMA_DATA_DIR` is a test, whose projects are in the temporary folder.
    pub fn of(data_dir: &Path) -> Self {
        let is_test = data_dir_override().is_some();
        let mut folders = vec![data_dir.join(DEV_PROJECTS_DIR_NAME)];
        if is_test {
            folders.push(env::temp_dir());
        }
        Self { folders, is_test }
    }
}

fn data_dir_override() -> Option<PathBuf> {
    env::var_os(DATA_DIR_ENV)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// Gives the old development data its new name, once.
pub fn move_old_dev_data(data_dir: &Path) {
    let old = data_dir.with_file_name(OLD_DEV_DATA_DIR_NAME);
    if data_dir_override().is_none() && old.join("koma.db").is_file() && !data_dir.exists() {
        // Dev only starts empty when it can't be moved.
        let _ = std::fs::rename(old, data_dir);
    }
}

/// Build profile controlling whether `KOMA_DATA_DIR` overrides are honored.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuildKind {
    Development,
    Release,
}

impl BuildKind {
    /// Returns `Development` in Koma Dev and `Release` in the daily app.
    pub fn current() -> Self {
        if IS_DEV_BUILD {
            Self::Development
        } else {
            Self::Release
        }
    }
}

/// Options identifying the app root when launched from either `Koma.exe` or `cli\Koma-CLI.exe`.
pub fn app_root_options() -> fuzen_launch::AppRootOptions {
    fuzen_launch::AppRootOptions {
        launcher_names: vec!["Koma.exe".to_owned()],
        nested_subdirs: vec!["cli".to_owned()],
    }
}

/// Move options excluding WebView2 cache locks so restart-to-move succeeds cleanly.
pub fn move_data_options() -> fuzen_launch::DataMoveOptions {
    fuzen_launch::DataMoveOptions {
        webview_folders: vec!["EBWebView".into(), "WebView".into()],
        excluded_top_level_dirs: vec!["EBWebView".into(), "WebView".into()],
        ..fuzen_launch::DataMoveOptions::default()
    }
}

/// Returns `%LOCALAPPDATA%\io.github.fuzen777.koma` on Windows.
pub fn real_app_data_dir() -> Option<PathBuf> {
    fuzen_launch::local_app_data_dir()
        .ok()
        .or_else(dirs::data_local_dir)
        .map(|dir| dir.join(APP_IDENTIFIER))
}

/// Resolves install status and active data folder for a release executable (`Koma.exe` or `cli\Koma-CLI.exe`).
pub fn resolve_release_location_from_exe(
    exe_path: &Path,
) -> Option<fuzen_launch::ResolvedLocation> {
    let exe_dir = exe_path.parent()?;
    let app_root = fuzen_launch::find_app_root(exe_dir, &app_root_options());
    let app_data = real_app_data_dir()?;
    Some(fuzen_launch::resolve_data_location(
        &app_root,
        &app_data,
        &[],
    ))
}

/// Resolves Koma's app data directory using environment override (in development) or `.meta.json`/AppData (in release).
pub fn resolve_data_dir(build: BuildKind) -> KomaResult<PathBuf> {
    if build == BuildKind::Release
        && let Ok(exe_path) = env::current_exe()
        && let Some(resolved) = resolve_release_location_from_exe(&exe_path)
    {
        return Ok(resolved.data_dir);
    }
    let local_app_data = dirs::data_local_dir();
    let data_dir = resolve_data_dir_with(build, data_dir_override(), local_app_data)?;
    if build == BuildKind::Development && real_app_data_dir().is_some_and(|daily| daily == data_dir)
    {
        return Err(KomaError::Validation(
            "Koma Dev never opens the daily app's data".to_string(),
        ));
    }
    Ok(data_dir)
}

/// Pure testable resolver separating env/system lookup from folder selection rules.
pub fn resolve_data_dir_with(
    build: BuildKind,
    env_override: Option<PathBuf>,
    local_app_data: Option<PathBuf>,
) -> KomaResult<PathBuf> {
    match build {
        BuildKind::Development => {
            if let Some(dir) = env_override.filter(|p| !p.as_os_str().is_empty()) {
                return Ok(dir);
            }
            let base = local_app_data.ok_or_else(|| {
                KomaError::NotFound("System local app data directory is unavailable".to_string())
            })?;
            Ok(base.join(DEV_APP_IDENTIFIER))
        }
        BuildKind::Release => {
            let base = local_app_data.ok_or_else(|| {
                KomaError::NotFound("System local app data directory is unavailable".to_string())
            })?;
            Ok(base.join(APP_IDENTIFIER))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use fuzen_launch::{AppMeta, DataLocationKind, InstallKind, write_meta_atomic};
    use std::fs;

    #[test]
    fn resolves_dev_override_release_isolation_and_fallback() {
        let custom = PathBuf::from(r"D:\Dev\koma\data");
        let local = PathBuf::from(r"C:\Users\Test\AppData\Local");

        assert_eq!(
            resolve_data_dir_with(
                BuildKind::Development,
                Some(custom.clone()),
                Some(local.clone())
            )
            .unwrap(),
            custom
        );

        assert_eq!(
            resolve_data_dir_with(BuildKind::Development, None, Some(local.clone())).unwrap(),
            local.join(DEV_APP_IDENTIFIER)
        );

        // Release builds ignore KOMA_DATA_DIR overrides so installed apps never read dev data.
        assert_eq!(
            resolve_data_dir_with(BuildKind::Release, Some(custom), Some(local.clone())).unwrap(),
            local.join(APP_IDENTIFIER)
        );

        assert!(resolve_data_dir_with(BuildKind::Release, None, None).is_err());
    }

    #[test]
    fn cli_inside_nested_folder_shares_parent_app_root_and_meta() {
        let root = tempfile::tempdir().unwrap();
        let cli_dir = root.path().join("cli");
        fs::create_dir_all(&cli_dir).unwrap();
        write_meta_atomic(
            root.path(),
            &AppMeta {
                install_kind: Some(InstallKind::Portable),
                data_location: Some(DataLocationKind::Local),
                ..AppMeta::default()
            },
        )
        .unwrap();

        let detected_root = fuzen_launch::find_app_root(&cli_dir, &app_root_options());
        assert_eq!(detected_root, root.path());

        let app_data = tempfile::tempdir().unwrap();
        let resolved = fuzen_launch::resolve_data_location(&detected_root, app_data.path(), &[]);
        assert_eq!(resolved.data_location, DataLocationKind::Local);
        assert_eq!(resolved.data_dir, root.path().join("data"));
    }
}
