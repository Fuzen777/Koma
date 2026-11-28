//! Application data folder resolution isolating development/test state from installed releases.

use std::env;
use std::path::PathBuf;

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

/// Resolves Koma's app data directory using environment override (in development) or system local data dir.
pub fn resolve_data_dir(build: BuildKind) -> KomaResult<PathBuf> {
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
}
