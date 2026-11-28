//! Domain errors with stable error codes for CLI, MCP, and Tauri IPC.

use thiserror::Error;

/// Unified error type returned across `koma-core`.
#[derive(Debug, Error)]
pub enum KomaError {
    #[error("{0}")]
    Validation(String),

    #[error("{0}")]
    NotFound(String),

    #[error("{0}")]
    Conflict(String),

    #[error("{0}")]
    ProjectNotFound(String),

    #[error("Unsupported schema version {found} (max supported: {max_supported})")]
    UnsupportedSchemaVersion { found: u32, max_supported: u32 },

    #[error("SQLite error: {0}")]
    Sqlite(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

impl From<rusqlite::Error> for KomaError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sqlite(error.to_string())
    }
}

impl KomaError {
    /// Returns a machine-readable `UPPER_SNAKE` error code for CLI `--json` and MCP responses.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Validation(_) => "VALIDATION_ERROR",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Conflict(_) => "CONFLICT",
            Self::ProjectNotFound(_) => "PROJECT_NOT_FOUND",
            Self::UnsupportedSchemaVersion { .. } => "UNSUPPORTED_SCHEMA_VERSION",
            Self::Sqlite(_) => "SQLITE_ERROR",
            Self::Io(_) => "IO_ERROR",
            Self::Json(_) => "JSON_ERROR",
        }
    }
}

/// Convenience result alias for `koma-core`.
pub type KomaResult<T> = Result<T, KomaError>;
