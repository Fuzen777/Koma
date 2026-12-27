//! Application data folder resolution isolating development/test state from installed releases
//! and keeping `Koma.exe` and `cli\koma.exe` pointed at the same `.meta.json`-resolved folder.

use std::env;
use std::path::{Path, PathBuf};

use crate::error::{KomaError, KomaResult};

pub const DATA_DIR_ENV: &str = "KOMA_DATA_DIR";
pub const APP_IDENTIFIER: &str = "io.github.fuzen777.koma";
pub const DEV_DATA_DIR_NAME: &str = "Koma Dev";

/// Build profile controlling whether `KOMA_DATA_DIR` overrides are honored.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuildKind {
    Development,
    Release,
}

impl BuildKind {
    /// Returns `Development` in debug builds and `Release` in optimized release builds.
    pub fn current() -> Self {
        if cfg!(debug_assertions) {
            Self::Development
        } else {
            Self::Release
        }
    }
}

/// Options identifying the app root when launched from either `Koma.exe` or `cli\koma.exe`.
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

/// Resolves install status and active data folder for a release executable (`Koma.exe` or `cli\koma.exe`).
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
    let env_override = env::var_os(DATA_DIR_ENV)
        .filter(|val| !val.is_empty())
        .map(PathBuf::from);
    let local_app_data = dirs::data_local_dir();
    resolve_data_dir_with(build, env_override, local_app_data)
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
            Ok(base.join(DEV_DATA_DIR_NAME))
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
            local.join(DEV_DATA_DIR_NAME)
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
