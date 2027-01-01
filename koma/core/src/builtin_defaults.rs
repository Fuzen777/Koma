//! Koma's built-in defaults beyond statuses, types and labels (built-in templates), and the
//! one-time upgrade that brings an older configuration up to the current built-ins (KOMA-057).
//!
//! The upgrade matches items by ID. An item with a built-in's ID becomes the built-in version
//! (its label, or, in the first upgrade, the whole template), a missing built-in is added, retired
//! label IDs take their new ID, and the retired parked statuses give way to Parked. Everything
//! else (the user's own items, hidden built-ins) is left alone.

use crate::model::{
    AppSettings, BoardGrouping, CustomBoardColumn, CustomColumnKind, LABEL_CONDITIONAL,
    LABEL_LATER, LABEL_MAYBE, LabelDef, PARKED_STATUS_ID, ProjectConfig, StatusDef, Template,
    TypeDef, default_labels, default_statuses, default_types,
};

/// The set of built-in defaults this version of Koma ships. Raise it when they change, and teach
/// [`upgrade_settings`] / [`upgrade_project_config`] the difference.
///
/// 1: KOMA-057 (In Progress, eight types, five labels, a template per type).
/// 2: KOMA-091 (one Parked status; Maybe, Conditional and Later labels).
/// 3: KOMA-092 (types and templates start with Feature, Bug, Improvement).
/// 4: KOMA-117 (Concern template allows empty headers).
/// 5: KOMA-129 (Epic and Milestone built-in labels).
/// 6: KOMA-180 (a project's board view keeps only what differs from the global one).
/// 7: KOMA-184 (the global board view splits Status and Type columns into sub-groups).
/// 8: KOMA-181 (Bug template starts with Context and leaves out empty sections).
/// 9: KOMA-182 (Ongoing built-in label).
/// 10: KOMA-187 (Improvement template starts with Goal and leaves out empty sections).
/// 11: KOMA-209 (Sent Back built-in label).
pub const BUILTIN_DEFAULTS_VERSION: u32 = 11;

/// The built-in Bug template's body before KOMA-181.
const BUG_BODY_BEFORE_CONTEXT: &str = "## Steps to Reproduce\n\n## Expected\n\n## Actual\n";

/// The built-in Improvement template's body before KOMA-187.
const IMPROVEMENT_BODY_BEFORE_GOAL: &str = "## Current\n\n## Proposed\n";

/// One built-in template per type. Section templates use Enforce Structure; Task, Chore and Docs
/// are free text.
pub fn default_global_templates() -> Vec<Template> {
    let sections: [(&str, &str, &[&str]); 8] = [
        ("feature", "Feature", &["Goal", "Behavior", "Out of Scope"]),
        (
            "bug",
            "Bug",
            &["Context", "Steps to Reproduce", "Expected", "Actual"],
        ),
        (
            "improvement",
            "Improvement",
            &["Goal", "Current", "Proposed"],
        ),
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
            allow_empty_headers: matches!(id, "bug" | "improvement" | "concern"),
            default_subproject: None,
            checks: Vec::new(),
        })
        .collect()
}

/// Label IDs Koma used to ship, and the built-in label each became.
pub const RETIRED_LABELS: &[(&str, &str)] = &[
    ("only-if-proven-necessary", LABEL_CONDITIONAL),
    ("if-necessary", LABEL_CONDITIONAL),
    ("in-consideration", LABEL_MAYBE),
];

/// Parked status IDs Koma used to ship. Their tasks move to Parked with the label that says why.
pub const RETIRED_STATUSES: &[(&str, &str)] =
    &[("later", LABEL_LATER), ("in-consideration", LABEL_MAYBE)];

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

fn same(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

/// The built-in label a retired label ID became, if it is one.
pub fn renamed_label(id: &str) -> Option<&'static str> {
    RETIRED_LABELS
        .iter()
        .find(|(old, _)| same(old, id))
        .map(|(_, new)| *new)
}

fn is_retired_status(id: &str) -> bool {
    RETIRED_STATUSES.iter().any(|(old, _)| same(old, id))
}

/// Gives retired label IDs their new ID, dropping one whose new ID is already in the list.
fn rename_labels<T: Identified>(items: &mut Vec<T>) -> bool {
    let before = items.len();
    let mut changed = false;
    let mut seen: Vec<String> = Vec::new();
    items.retain_mut(|item| {
        if let Some(new) = renamed_label(item.id()) {
            *item.id_mut() = new.to_string();
            changed = true;
        }
        let key = item.id().to_ascii_lowercase();
        if seen.contains(&key) {
            return false;
        }
        seen.push(key);
        true
    });
    changed || items.len() != before
}

/// The same for a list of label IDs (task labels, hidden labels, template labels).
fn rename_label_ids(ids: &mut Vec<String>) -> bool {
    let before = ids.clone();
    let mut next: Vec<String> = Vec::new();
    for id in ids.iter() {
        let id = renamed_label(id).map_or_else(|| id.clone(), str::to_string);
        if !next.iter().any(|seen| same(seen, &id)) {
            next.push(id);
        }
    }
    *ids = next;
    *ids != before
}

fn renamed_status(id: &str) -> String {
    if is_retired_status(id) {
        PARKED_STATUS_ID.to_string()
    } else {
        id.to_string()
    }
}

/// Replaces the retired parked statuses with Parked, where the first of them stood.
fn retire_statuses(statuses: &mut Vec<StatusDef>) -> bool {
    let Some(position) = statuses.iter().position(|s| is_retired_status(&s.id)) else {
        return false;
    };
    let has_parked = statuses.iter().any(|s| same(&s.id, PARKED_STATUS_ID));
    statuses.retain(|s| !is_retired_status(&s.id));
    if !has_parked {
        let parked = default_statuses()
            .into_iter()
            .find(|s| s.id == PARKED_STATUS_ID)
            .expect("Parked is a built-in status");
        statuses.insert(position.min(statuses.len()), parked);
    }
    for (order, status) in statuses.iter_mut().enumerate() {
        status.order = order as u32;
    }
    true
}

/// Points Custom board columns at Parked instead of a retired status, dropping a duplicate.
fn retire_layout_statuses(layout: &mut Vec<CustomBoardColumn>) -> bool {
    let before = layout.clone();
    let mut seen: Vec<String> = Vec::new();
    layout.retain_mut(|column| {
        if column.kind == CustomColumnKind::Status {
            column.id = renamed_status(&column.id);
        }
        let mut statuses: Vec<String> = Vec::new();
        for status in column.statuses.iter().map(|s| renamed_status(s)) {
            if !statuses.iter().any(|s| same(s, &status)) {
                statuses.push(status);
            }
        }
        column.statuses = statuses;
        let key = format!("{:?}:{}", column.kind, column.id.to_ascii_lowercase());
        if seen.contains(&key) {
            return false;
        }
        seen.push(key);
        true
    });
    *layout != before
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
        match items.iter_mut().find(|item| same(item.id(), builtin.id())) {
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

fn adopt_all(
    statuses: &mut Vec<StatusDef>,
    types: &mut Vec<TypeDef>,
    labels: &mut Vec<LabelDef>,
    add_statuses: bool,
) -> bool {
    let mut changed = adopt_builtins(
        statuses,
        &default_statuses(),
        add_statuses,
        |item: &mut StatusDef, builtin: &StatusDef| item.label.clone_from(&builtin.label),
    );
    changed |= adopt_builtins(
        types,
        &default_types(),
        true,
        |item: &mut TypeDef, builtin: &TypeDef| item.label.clone_from(&builtin.label),
    );
    changed |= adopt_builtins(
        labels,
        &default_labels(),
        true,
        |item: &mut LabelDef, builtin: &LabelDef| item.label.clone_from(&builtin.label),
    );
    changed
}

/// Puts built-in items first, in Koma's order; the user's own keep their order after them.
fn sort_builtins_first<T: Identified>(items: &mut [T], builtin_ids: &[String]) -> bool {
    let rank = |item: &T| {
        builtin_ids
            .iter()
            .position(|id| same(id, item.id()))
            .unwrap_or(builtin_ids.len())
    };
    let before: Vec<String> = items.iter().map(|item| item.id().to_string()).collect();
    items.sort_by_key(|item| rank(item));
    items
        .iter()
        .map(Identified::id)
        .ne(before.iter().map(String::as_str))
}

fn builtin_type_ids() -> Vec<String> {
    default_types().into_iter().map(|t| t.id).collect()
}

/// Upgrades a template's labels and status to the current built-ins.
fn upgrade_template(template: &mut Template) -> bool {
    let mut changed = rename_label_ids(&mut template.default_labels);
    if let Some(status) = template.default_status.as_mut()
        && is_retired_status(status)
    {
        *status = PARKED_STATUS_ID.to_string();
        changed = true;
    }
    changed
}

/// Saved board views used to be full copies of the view at the time, so they stopped following the
/// global one. Nothing a board shows changes here: a sort or grouping equal to the global one follows
/// it again, and one that differs stays the project's own.
fn unlink_copied_board_views(settings: &mut AppSettings) {
    let global = settings.default_board_view.clone().unwrap_or_default();
    let global_sort = global.sort.unwrap_or_default();
    let global_grouping = global.group_by.unwrap_or(BoardGrouping::Status);
    for (project_uid, prefs) in &mut settings.board_views {
        let sort = prefs.sort.take().unwrap_or_default();
        prefs.sort = (sort != global_sort).then_some(sort);
        prefs.sub_grouped.get_or_insert_default();
        // The older per-project Type choice comes before the global grouping, so it keeps its value.
        if !settings.board_type_view_projects.contains(project_uid) {
            let grouping = prefs.group_by.unwrap_or(BoardGrouping::Status);
            prefs.group_by = (grouping != global_grouping).then_some(grouping);
        }
    }
}

/// Gives a built-in template its current body when it still has the one it shipped with.
fn refresh_unedited_template(settings: &mut AppSettings, id: &str, shipped_body: &str) {
    if let Some(builtin) = default_global_templates()
        .into_iter()
        .find(|template| template.id == id)
        && let Some(template) = settings
            .global_templates
            .iter_mut()
            .find(|template| same(&template.id, id))
        && template.body.trim() == shipped_body.trim()
    {
        template.body = builtin.body;
        template.allow_empty_headers = builtin.allow_empty_headers;
    }
}

/// Brings the global configuration, templates and board layouts up to the current built-ins.
/// Returns whether anything changed; the caller saves the settings.
pub fn upgrade_settings(settings: &mut AppSettings) -> bool {
    let from = settings.builtin_defaults_version;
    if from >= BUILTIN_DEFAULTS_VERSION {
        return false;
    }
    let global = &mut settings.global_taxonomy;
    rename_labels(&mut global.labels);
    retire_statuses(&mut global.statuses);
    let mut hidden: Vec<String> = Vec::new();
    for key in &global.hidden_builtins {
        let key = match key.split_once(':') {
            Some((kind, id)) if same(kind, "label") => {
                format!("label:{}", renamed_label(id).unwrap_or(id))
            }
            // Parked replaces the retired statuses and is never hidden by their choice.
            Some((kind, id)) if same(kind, "status") && is_retired_status(id) => continue,
            _ => key.clone(),
        };
        if !hidden.iter().any(|k| same(k, &key)) {
            hidden.push(key);
        }
    }
    global.hidden_builtins = hidden;
    adopt_all(
        &mut global.statuses,
        &mut global.types,
        &mut global.labels,
        true,
    );

    // Same-ID templates became the built-in ones only in the first upgrade, so templates edited
    // since are kept; later upgrades only add missing ones.
    adopt_builtins(
        &mut settings.global_templates,
        &default_global_templates(),
        true,
        |item: &mut Template, builtin: &Template| {
            if from < 1 {
                *item = builtin.clone();
            }
        },
    );
    for template in &mut settings.global_templates {
        upgrade_template(template);
    }
    if from < 3 {
        sort_builtins_first(&mut global.types, &builtin_type_ids());
        let template_ids: Vec<String> = default_global_templates()
            .into_iter()
            .map(|t| t.id)
            .collect();
        sort_builtins_first(&mut settings.global_templates, &template_ids);
    }
    if from < 4
        && let Some(concern) = settings
            .global_templates
            .iter_mut()
            .find(|template| same(&template.id, crate::model::CONCERN_TYPE_ID))
    {
        concern.allow_empty_headers = true;
    }
    // An edited template is the user's own and stays as it is.
    if from < 8 {
        refresh_unedited_template(settings, "bug", BUG_BODY_BEFORE_CONTEXT);
    }
    if from < 10 {
        refresh_unedited_template(settings, "improvement", IMPROVEMENT_BODY_BEFORE_GOAL);
    }
    if from < 6 {
        unlink_copied_board_views(settings);
    }
    // A global view saved before the default changed would keep it from reaching new projects.
    if from < 7
        && let Some(global) = settings.default_board_view.as_mut()
    {
        global.sub_grouped = Some(vec![BoardGrouping::Status, BoardGrouping::Type]);
    }
    retire_layout_statuses(&mut settings.board_custom_layout);
    for prefs in settings
        .board_views
        .values_mut()
        .chain(settings.default_board_view.as_mut())
    {
        if let Some(layout) = prefs.custom_layout.as_mut() {
            retire_layout_statuses(layout);
        }
    }
    settings.builtin_defaults_version = BUILTIN_DEFAULTS_VERSION;
    true
}

/// Brings one project's configuration up to the current built-ins. A project with its own lists
/// gets the missing built-ins and the built-in version of same-ID items; a project following the
/// global configuration drops its own copies of built-ins, which the global ones replace. Both
/// lose the retired parked statuses for Parked and the retired labels for their new IDs. Returns
/// whether anything changed.
pub fn upgrade_project_config(config: &mut ProjectConfig) -> bool {
    let mut changed = rename_labels(&mut config.labels);
    changed |= retire_statuses(&mut config.statuses);
    for template in &mut config.templates {
        changed |= upgrade_template(template);
    }
    match config.overrides.as_mut() {
        Some(overrides) => {
            changed |= rename_labels(&mut overrides.added_labels);
            changed |= rename_label_ids(&mut overrides.hidden_labels);
            let hidden_before = overrides.hidden_statuses.len();
            overrides
                .hidden_statuses
                .retain(|id| !is_retired_status(id));
            changed |= overrides.hidden_statuses.len() != hidden_before;
            let board_before = overrides.board.len();
            overrides.board.retain(|id, _| !is_retired_status(id));
            changed |= overrides.board.len() != board_before;
            let builtin = |id: &str, list: &[String]| list.iter().any(|b| same(b, id));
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
                .retain(|s| !builtin(&s.id, &statuses) && !is_retired_status(&s.id));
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
            changed |= adopt_all(
                &mut config.statuses,
                &mut config.types,
                &mut config.labels,
                false,
            );
            changed |= sort_builtins_first(&mut config.types, &builtin_type_ids());
        }
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{BoardViewPrefs, LABEL_DESIGN, SortKey, SortPrefs, StatusGroup};

    fn label(id: &str, text: &str) -> LabelDef {
        LabelDef {
            id: id.to_string(),
            label: text.to_string(),
            color: None,
            ephemeral: false,
        }
    }

    fn parked(id: &str, label: &str) -> StatusDef {
        StatusDef {
            id: id.to_string(),
            label: label.to_string(),
            group: StatusGroup::Parked,
            visible_on_board: false,
            order: 9,
            color: None,
        }
    }

    /// The statuses Koma shipped before KOMA-091.
    fn old_statuses() -> Vec<StatusDef> {
        let mut statuses: Vec<StatusDef> = default_statuses()
            .into_iter()
            .filter(|s| s.id != PARKED_STATUS_ID)
            .collect();
        statuses[2].label = "Current".to_string();
        statuses.push(parked("later", "Later"));
        statuses.push(parked("in-consideration", "In Consideration"));
        statuses
    }

    #[test]
    fn upgrades_a_first_configuration_to_the_current_built_ins() {
        let mut settings = AppSettings {
            builtin_defaults_version: 0,
            ..AppSettings::default()
        };
        let global = &mut settings.global_taxonomy;
        global.labels = vec![
            label("quick-win", "Quick Win"),
            label("only-if-proven-necessary", "Only If Proven Necessary"),
            label(LABEL_DESIGN, "Needs Design"),
            label("mine", "Mine"),
        ];
        global.types.retain(|t| t.id == "bug");
        global.statuses = old_statuses();
        global.hidden_builtins = vec!["status:later".to_string()];
        settings.global_templates = vec![Template {
            body: "## Short Description
"
            .to_string(),
            default_status: Some("in-consideration".to_string()),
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
                ("conditional", "Conditional"),
                ("design", "Design"),
                ("mine", "Mine"),
                ("maybe", "Maybe"),
                ("later", "Later"),
                ("agent-ready", "Agent Ready"),
                ("breaking-change", "Breaking Change"),
                ("epic", "Epic"),
                ("milestone", "Milestone"),
                ("ongoing", "Ongoing"),
                ("sent-back", "Sent Back"),
            ]
        );
        assert_eq!(global.types.len(), default_types().len());
        let statuses: Vec<(&str, &str)> = global
            .statuses
            .iter()
            .map(|s| (s.id.as_str(), s.label.as_str()))
            .collect();
        assert_eq!(statuses[2], ("current", "In Progress"));
        assert_eq!(statuses.last(), Some(&("parked", "Parked")));
        assert_eq!(statuses.len(), 6);
        assert!(global.hidden_builtins.is_empty());
        assert_eq!(settings.global_templates.len(), 8);
        assert_eq!(
            settings.global_templates[0].body,
            "## Goal

## Behavior

## Out of Scope
"
        );
        assert!(!upgrade_settings(&mut settings));
    }

    #[test]
    fn a_second_upgrade_keeps_edited_templates() {
        let mut settings = AppSettings {
            builtin_defaults_version: 1,
            ..AppSettings::default()
        };
        settings.global_taxonomy.statuses = old_statuses();
        settings.global_templates[0].body = "## Mine
"
        .to_string();
        settings.global_templates.pop();
        assert!(upgrade_settings(&mut settings));
        assert_eq!(
            settings.global_templates[0].body,
            "## Mine
"
        );
        assert_eq!(settings.global_templates.len(), 8);
    }

    #[test]
    fn v4_upgrade_allows_empty_headers_on_concern_without_clobbering_body() {
        let mut settings = AppSettings {
            builtin_defaults_version: 3,
            ..AppSettings::default()
        };
        let concern = settings
            .global_templates
            .iter_mut()
            .find(|t| t.id == "concern")
            .expect("built-in concern template exists");
        concern.allow_empty_headers = false;
        concern.body = "## Observation\n\n## Trigger to Act\n".to_string();

        assert!(upgrade_settings(&mut settings));
        assert_eq!(settings.builtin_defaults_version, BUILTIN_DEFAULTS_VERSION);
        let upgraded = settings
            .global_templates
            .iter()
            .find(|t| t.id == "concern")
            .unwrap();
        assert!(upgraded.allow_empty_headers);
        assert_eq!(upgraded.body, "## Observation\n\n## Trigger to Act\n");
        assert!(!upgrade_settings(&mut settings));
    }

    #[test]
    fn v5_upgrade_adds_epic_and_milestone_while_preserving_hidden_and_custom_labels() {
        let mut settings = AppSettings {
            builtin_defaults_version: 4,
            ..AppSettings::default()
        };
        settings
            .global_taxonomy
            .labels
            .retain(|l| l.id != "epic" && l.id != "milestone");
        settings
            .global_taxonomy
            .labels
            .push(label("release-gate", "Release Gate"));
        settings
            .global_taxonomy
            .hidden_builtins
            .push("label:epic".to_string());

        assert!(upgrade_settings(&mut settings));
        assert_eq!(settings.builtin_defaults_version, BUILTIN_DEFAULTS_VERSION);
        let ids: Vec<&str> = settings
            .global_taxonomy
            .labels
            .iter()
            .map(|l| l.id.as_str())
            .collect();
        assert!(ids.contains(&"epic"));
        assert!(ids.contains(&"milestone"));
        assert!(ids.contains(&"release-gate"));
        assert!(
            settings
                .global_taxonomy
                .hidden_builtins
                .contains(&"label:epic".to_string())
        );
        assert!(!upgrade_settings(&mut settings));
    }

    #[test]
    fn v6_upgrade_relinks_copied_board_views_without_changing_what_they_show() {
        let by_priority = SortPrefs {
            key: SortKey::Priority,
            descending: true,
            ..SortPrefs::default()
        };
        let copied = |sort: SortPrefs, group_by| BoardViewPrefs {
            group_by,
            sort: Some(sort),
            sub_grouped: Some(Vec::new()),
            ..BoardViewPrefs::default()
        };
        let mut settings = AppSettings {
            builtin_defaults_version: 5,
            default_board_view: Some(copied(by_priority.clone(), Some(BoardGrouping::Type))),
            board_type_view_projects: vec!["older".to_string()],
            ..AppSettings::default()
        };
        settings.board_views.extend([
            (
                "same".to_string(),
                copied(by_priority.clone(), Some(BoardGrouping::Type)),
            ),
            ("own".to_string(), copied(SortPrefs::default(), None)),
            (
                "older".to_string(),
                copied(by_priority.clone(), Some(BoardGrouping::Type)),
            ),
            ("bare".to_string(), BoardViewPrefs::default()),
        ]);

        assert!(upgrade_settings(&mut settings));
        let views = &settings.board_views;
        assert_eq!(views["same"].sort, None);
        assert_eq!(views["same"].group_by, None);
        assert_eq!(views["same"].sub_grouped, Some(Vec::new()));
        assert_eq!(views["own"].sort, Some(SortPrefs::default()));
        assert_eq!(views["own"].group_by, Some(BoardGrouping::Status));
        assert_eq!(views["older"].group_by, Some(BoardGrouping::Type));
        assert_eq!(views["bare"].sort, Some(SortPrefs::default()));
        assert_eq!(views["bare"].sub_grouped, Some(Vec::new()));
        assert!(!upgrade_settings(&mut settings));
    }

    #[test]
    fn v7_upgrade_turns_on_sub_groups_globally_and_leaves_saved_project_views_alone() {
        let without_sub_groups = BoardViewPrefs {
            sub_grouped: Some(Vec::new()),
            ..BoardViewPrefs::default()
        };
        let mut settings = AppSettings {
            builtin_defaults_version: 6,
            default_board_view: Some(without_sub_groups.clone()),
            ..AppSettings::default()
        };
        settings
            .board_views
            .insert("saved".to_string(), without_sub_groups.clone());

        assert!(upgrade_settings(&mut settings));
        assert_eq!(
            settings
                .default_board_view
                .as_ref()
                .unwrap()
                .sub_grouped
                .as_deref(),
            Some([BoardGrouping::Status, BoardGrouping::Type].as_slice())
        );
        assert_eq!(settings.board_views["saved"], without_sub_groups);
        assert!(!upgrade_settings(&mut settings));
    }

    fn upgraded_template(from: u32, id: &str, body: &str) -> Template {
        let mut settings = AppSettings {
            builtin_defaults_version: from,
            ..AppSettings::default()
        };
        let template = settings
            .global_templates
            .iter_mut()
            .find(|t| t.id == id)
            .expect("built-in template exists");
        template.body = body.to_string();
        template.allow_empty_headers = false;
        assert!(upgrade_settings(&mut settings));
        settings
            .global_templates
            .into_iter()
            .find(|t| t.id == id)
            .unwrap()
    }

    #[test]
    fn upgrades_new_sections_into_unedited_templates_only() {
        for (from, id, shipped_body, upgraded_start) in [
            (
                7,
                "bug",
                BUG_BODY_BEFORE_CONTEXT,
                "## Context\n\n## Steps to Reproduce\n",
            ),
            (
                9,
                "improvement",
                IMPROVEMENT_BODY_BEFORE_GOAL,
                "## Goal\n\n## Current\n\n## Proposed\n",
            ),
        ] {
            let unedited = upgraded_template(from, id, shipped_body);
            assert!(unedited.body.starts_with(upgraded_start));
            assert!(unedited.allow_empty_headers);

            let edited = upgraded_template(from, id, "## Mine\n");
            assert_eq!(edited.body, "## Mine\n");
            assert!(!edited.allow_empty_headers);
        }
    }

    #[test]
    fn upgrades_a_project_with_its_own_lists() {
        let mut config = ProjectConfig::default_for("Koma", "KOMA").unwrap();
        config.statuses = old_statuses();
        config.labels = vec![
            label("quick-win", "Quick Win"),
            label("only-if-proven-necessary", "Only If Proven Necessary"),
            label("if-necessary", "If Necessary"),
            label("in-consideration", "In Consideration"),
            label("mine", "Mine"),
        ];
        config.types.retain(|t| t.id != "docs");
        assert!(upgrade_project_config(&mut config));
        let ids: Vec<&str> = config.labels.iter().map(|l| l.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "quick-win",
                "conditional",
                "maybe",
                "mine",
                "later",
                "design",
                "agent-ready",
                "breaking-change",
                "epic",
                "milestone",
                "ongoing",
                "sent-back"
            ]
        );
        let statuses: Vec<&str> = config.statuses.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(
            statuses,
            ["triage", "pending", "current", "review", "done", "parked"]
        );
        assert_eq!(config.statuses[2].label, "In Progress");
        assert!(config.types.iter().any(|t| t.id == "docs"));
        assert!(!upgrade_project_config(&mut config));
    }
}
