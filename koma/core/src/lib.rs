//! UI-free domain core for Koma.

pub mod agents_md;
pub mod backup;
pub mod builtin_defaults;
pub mod changelog;
pub mod check_templates;
pub mod checks;
pub mod cli_path;
pub mod cli_version;
pub mod config;
pub mod db;
pub mod engine;
pub mod error;
pub mod files;
pub mod git;
pub mod git_sync;
pub mod github;
pub mod id;
pub mod inheritance;
pub mod mcp_core;
pub mod mcp_replies;
pub mod model;
pub mod order;
pub mod prime;
pub mod project_icons;
pub mod project_templates;
pub mod releases;
pub mod signals;
pub mod similar;
pub mod skills;
pub mod synced_tasks;
pub mod task_files;
pub mod template_structure;
pub mod tracker;
pub mod watcher;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Basic application metadata shared across `koma-core`, `koma` CLI, and the Tauri shell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppMeta {
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub data_folder: String,
    #[serde(default)]
    pub install_status: String,
    #[serde(default)]
    pub data_location: String,
    #[serde(default)]
    pub other_data_folder: String,
    #[serde(default)]
    pub can_use_local_data: bool,
    #[serde(default)]
    pub read_only_reason: Option<String>,
}

/// Returns application name and workspace crate version.
pub fn app_meta() -> AppMeta {
    AppMeta {
        name: "Koma".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_folder: String::new(),
        install_status: String::new(),
        data_location: String::new(),
        other_data_folder: String::new(),
        can_use_local_data: false,
        read_only_reason: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_meta_reports_koma_and_version() {
        let meta = app_meta();
        assert_eq!(meta.name, "Koma");
        assert!(!meta.version.is_empty());
    }
}
