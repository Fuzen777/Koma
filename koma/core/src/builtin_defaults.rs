//! Koma's built-in defaults beyond statuses, types and labels (built-in templates), and the
//! one-time upgrade that brings an older configuration up to the current built-ins (KOMA-057).
//!
//! The upgrade matches items by ID. An item with a built-in's ID becomes the built-in version
//! (its label, or the whole template), a missing built-in is added, and the old If Necessary ID
//! is renamed. Everything else (the user's own items, hidden built-ins) is left alone.

use crate::model::{
    AppSettings, LABEL_IF_NECESSARY, LABEL_ONLY_IF_PROVEN_NECESSARY, LabelDef, ProjectConfig,
    StatusDef, Template, TypeDef, default_labels, default_statuses, default_types,
};

/// The set of built-in defaults this version of Koma ships. Raise it when they change, and teach
/// [`upgrade_settings`] / [`upgrade_project_config`] the difference.
pub const BUILTIN_DEFAULTS_VERSION: u32 = 1;

/// One built-in template per type. Section templates use Enforce Structure; Task, Chore and Docs
/// are free text.
pub fn default_global_templates() -> Vec<Template> {
    let sections: [(&str, &str, &[&str]); 8] = [
        ("bug", "Bug", &["Steps to Reproduce", "Expected", "Actual"]),
        ("feature", "Feature", &["Goal", "Behavior", "Out of Scope"]),
        ("improvement", "Improvement", &["Current", "Proposed"]),
        (
            "concern",
            "Concern",
            &["Observation", "Why It Matters", "Trigger to Act"],
        ),
        ("idea", "Idea", &["Idea", "Why"]),
        ("task", "Task", &[]),
        ("chore", "Chore", &[]),
        ("docs", "Docs", &[]),
    ];
    sections
        .into_iter()
        .map(|(id, name, headings)| Template {
            id: id.to_string(),
            name: name.to_string(),
            title_prefix: None,
            default_type: Some(id.to_string()),
            default_status: None,
            default_priority: None,
            default_labels: Vec::new(),
            body: headings
                .iter()
                .map(|heading| format!("## {heading}\n"))
                .collect::<Vec<_>>()
                .join("\n"),
            discard_untouched_body: !headings.is_empty(),
            enforce_structure: !headings.is_empty(),
            allow_empty_headers: false,
            default_subproject: None,
        })
        .collect()
}

trait Identified {
    fn id_mut(&mut self) -> &mut String;
    fn id(&self) -> &str;
}

macro_rules! identified {
    ($($kind:ty),*) => {$(
        impl Identified for $kind {
            fn id_mut(&mut self) -> &mut String {
                &mut self.id
            }
            fn id(&self) -> &str {
                &self.id
            }
        }
    )*};
}
identified!(StatusDef, TypeDef, LabelDef, Template);

/// Renames the old If Necessary ID, dropping it when the new ID is already there.
fn rename_if_necessary<T: Identified>(items: &mut Vec<T>) -> bool {
    let has_new = items
        .iter()
        .any(|item| item.id().eq_ignore_ascii_case(LABEL_IF_NECESSARY));
    let before = items.len();
    if has_new {
        items.retain(|item| {
            !item
                .id()
                .eq_ignore_ascii_case(LABEL_ONLY_IF_PROVEN_NECESSARY)
        });
        return items.len() != before;
    }
    let mut changed = false;
    for item in items.iter_mut() {
        if item
            .id()
            .eq_ignore_ascii_case(LABEL_ONLY_IF_PROVEN_NECESSARY)
        {
            *item.id_mut() = LABEL_IF_NECESSARY.to_string();
            changed = true;
        }
    }
    changed
}

fn rename_if_necessary_ids(ids: &mut [String]) -> bool {
    let mut changed = false;
    for id in ids.iter_mut() {
        if id.eq_ignore_ascii_case(LABEL_ONLY_IF_PROVEN_NECESSARY) {
            *id = LABEL_IF_NECESSARY.to_string();
            changed = true;
        }
    }
    changed
}

/// Makes every item with a built-in's ID the built-in version (via `adopt`) and, with `add`,
/// appends the built-ins that are missing.
fn adopt_builtins<T: Identified + Clone + PartialEq>(
    items: &mut Vec<T>,
    builtins: &[T],
    add: bool,
    adopt: impl Fn(&mut T, &T),
) -> bool {
    let mut changed = false;
    for builtin in builtins {
        match items
            .iter_mut()
            .find(|item| item.id().eq_ignore_ascii_case(builtin.id()))
        {
            Some(item) => {
                let before = item.clone();
                adopt(item, builtin);
                changed |= *item != before;
            }
            None if add => {
                items.push(builtin.clone());
                changed = true;
            }
            None => {}
        }
    }
    changed
}

/// Brings the global configuration and templates up to the current built-ins. Returns whether
/// anything changed; the caller saves the settings.
pub fn upgrade_settings(settings: &mut AppSettings) -> bool {
    if settings.builtin_defaults_version >= BUILTIN_DEFAULTS_VERSION {
        return false;
    }
    let global = &mut settings.global_taxonomy;
    rename_if_necessary(&mut global.labels);
    rename_if_necessary_ids(&mut global.hidden_builtins);
    for key in global.hidden_builtins.iter_mut() {
        if key.eq_ignore_ascii_case(&format!("label:{LABEL_ONLY_IF_PROVEN_NECESSARY}")) {
            *key = format!("label:{LABEL_IF_NECESSARY}");
        }
    }
    adopt_builtins(
        &mut global.statuses,
        &default_statuses(),
        true,
        |item: &mut StatusDef, builtin: &StatusDef| item.label.clone_from(&builtin.label),
    );
    adopt_builtins(
        &mut global.types,
        &default_types(),
        true,
        |item: &mut TypeDef, builtin: &TypeDef| item.label.clone_from(&builtin.label),
    );
    adopt_builtins(
        &mut global.labels,
        &default_labels(),
        true,
        |item: &mut LabelDef, builtin: &LabelDef| item.label.clone_from(&builtin.label),
    );
    adopt_builtins(
        &mut settings.global_templates,
        &default_global_templates(),
        true,
        |item, builtin| *item = builtin.clone(),
    );
    settings.builtin_defaults_version = BUILTIN_DEFAULTS_VERSION;
    true
}

/// Brings one project's configuration up to the current built-ins. A project with its own lists
/// gets the missing built-ins and the built-in version of same-ID items; a project following the
/// global configuration drops its own copies of built-ins, which the global ones replace. Returns
/// whether anything changed.
pub fn upgrade_project_config(config: &mut ProjectConfig) -> bool {
    let mut changed = rename_if_necessary(&mut config.labels);
    for template in &mut config.templates {
        changed |= rename_if_necessary_ids(&mut template.default_labels);
    }
    match config.overrides.as_mut() {
        Some(overrides) => {
            changed |= rename_if_necessary(&mut overrides.added_labels);
            changed |= rename_if_necessary_ids(&mut overrides.hidden_labels);
            let builtin =
                |id: &str, list: &[String]| list.iter().any(|b| b.eq_ignore_ascii_case(id));
            let statuses: Vec<String> = default_statuses().into_iter().map(|s| s.id).collect();
            let types: Vec<String> = default_types().into_iter().map(|t| t.id).collect();
            let labels: Vec<String> = default_labels().into_iter().map(|l| l.id).collect();
            let before = (
                overrides.added_statuses.len(),
                overrides.added_types.len(),
                overrides.added_labels.len(),
            );
            overrides
                .added_statuses
                .retain(|s| !builtin(&s.id, &statuses));
            overrides.added_types.retain(|t| !builtin(&t.id, &types));
            overrides.added_labels.retain(|l| !builtin(&l.id, &labels));
            changed |= before
                != (
                    overrides.added_statuses.len(),
                    overrides.added_types.len(),
                    overrides.added_labels.len(),
                );
        }
        None => {
            changed |= adopt_builtins(
                &mut config.statuses,
                &default_statuses(),
                false,
                |item: &mut StatusDef, builtin: &StatusDef| item.label.clone_from(&builtin.label),
            );
            changed |= adopt_builtins(
                &mut config.types,
                &default_types(),
                true,
                |item: &mut TypeDef, builtin: &TypeDef| item.label.clone_from(&builtin.label),
            );
            changed |= adopt_builtins(
                &mut config.labels,
                &default_labels(),
                true,
                |item: &mut LabelDef, builtin: &LabelDef| item.label.clone_from(&builtin.label),
            );
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::LABEL_DESIGN;

    fn label(id: &str, text: &str) -> LabelDef {
        LabelDef {
            id: id.to_string(),
            label: text.to_string(),
        }
    }

    #[test]
    fn upgrades_an_older_configuration_once() {
        let mut settings = AppSettings {
            builtin_defaults_version: 0,
            ..AppSettings::default()
        };
        let global = &mut settings.global_taxonomy;
        global.labels = vec![
            label("quick-win", "Quick Win"),
            label(LABEL_ONLY_IF_PROVEN_NECESSARY, "Only If Proven Necessary"),
            label(LABEL_DESIGN, "Needs Design"),
            label("mine", "Mine"),
        ];
        global.types.retain(|t| t.id == "bug");
        global.statuses[2].label = "Current".to_string();
        settings.global_templates = vec![Template {
            body: "## Short Description\n".to_string(),
            ..default_global_templates()[1].clone()
        }];

        assert!(upgrade_settings(&mut settings));
        let global = &settings.global_taxonomy;
        let labels: Vec<(&str, &str)> = global
            .labels
            .iter()
            .map(|l| (l.id.as_str(), l.label.as_str()))
            .collect();
        assert_eq!(
            labels,
            [
                ("quick-win", "Quick Win"),
                ("if-necessary", "If Necessary"),
                ("design", "Design"),
                ("mine", "Mine"),
                ("agent-ready", "Agent Ready"),
                ("breaking-change", "Breaking Change"),
            ]
        );
        assert_eq!(global.types.len(), default_types().len());
        assert_eq!(global.statuses[2].label, "In Progress");
        assert_eq!(settings.global_templates.len(), 8);
        assert_eq!(
            settings.global_templates[0].body,
            "## Goal\n\n## Behavior\n\n## Out of Scope\n"
        );
        assert!(!upgrade_settings(&mut settings));
    }

    #[test]
    fn upgrades_a_project_with_its_own_lists() {
        let mut config = ProjectConfig::default_for("Koma", "KOMA").unwrap();
        config.labels = vec![
            label("quick-win", "Quick Win"),
            label(LABEL_ONLY_IF_PROVEN_NECESSARY, "Only If Proven Necessary"),
            label(LABEL_IF_NECESSARY, "If Necessary"),
            label("in-consideration", "In Consideration"),
        ];
        config.types.retain(|t| t.id != "docs");
        assert!(upgrade_project_config(&mut config));
        let ids: Vec<&str> = config.labels.iter().map(|l| l.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "quick-win",
                "if-necessary",
                "in-consideration",
                "design",
                "agent-ready",
                "breaking-change"
            ]
        );
        assert!(config.types.iter().any(|t| t.id == "docs"));
        assert!(!upgrade_project_config(&mut config));
    }
}
