//! Structured templates: a template's Markdown headings become fixed sections of the task description.
//!
//! Mirrors `koma/src/templateStructure.ts`, which drives the form in the app. The stored description stays
//! plain Markdown; this module only reads it to drop empty sections and to warn agents that stray from it.

use serde::Serialize;
use ts_rs::TS;

use crate::model::Template;

/// Heading title of the free-form area that takes anything fitting no section.
pub const NOTES_TITLE: &str = "Notes";

/// One fixed section of a structured template.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct TemplateSection {
    /// Heading line as written in the template, e.g. `## Steps To Reproduce`.
    pub heading: String,
    /// Heading text without the `#` marks.
    pub title: String,
    /// Text under the heading in the template, pre-filled for new tasks.
    pub starting_content: String,
}

struct HeadingBlock {
    heading: Option<String>,
    title: String,
    body: String,
}

fn normalize_title(title: &str) -> String {
    title.trim().to_lowercase()
}

fn parse_heading(line: &str) -> Option<String> {
    let trimmed = line.trim_end();
    let hashes = trimmed.chars().take_while(|c| *c == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = &trimmed[hashes..];
    if !rest.starts_with([' ', '\t']) {
        return None;
    }
    let title = rest.trim().trim_end_matches('#').trim();
    (!title.is_empty()).then(|| title.to_string())
}

fn is_fence(line: &str) -> bool {
    let trimmed = line.trim_start();
    trimmed.starts_with("```") || trimmed.starts_with("~~~")
}

/// Splits Markdown into blocks at headings, ignoring `#` lines inside fenced code.
fn split_heading_blocks(markdown: &str) -> Vec<HeadingBlock> {
    let mut blocks = vec![HeadingBlock {
        heading: None,
        title: String::new(),
        body: String::new(),
    }];
    let mut body_lines: Vec<Vec<&str>> = vec![Vec::new()];
    let mut inside_fence = false;
    for line in markdown.lines() {
        if is_fence(line) {
            inside_fence = !inside_fence;
        }
        let heading = if inside_fence {
            None
        } else {
            parse_heading(line)
        };
        if let Some(title) = heading {
            blocks.push(HeadingBlock {
                heading: Some(line.trim().to_string()),
                title,
                body: String::new(),
            });
            body_lines.push(Vec::new());
        } else if let Some(last) = body_lines.last_mut() {
            last.push(line);
        }
    }
    for (block, lines) in blocks.iter_mut().zip(body_lines) {
        block.body = lines.join("\n").trim().to_string();
    }
    blocks
}

/// The template's headings, except a heading titled Notes, which is the template's own Notes area.
pub fn template_sections(template: &Template) -> Vec<TemplateSection> {
    split_heading_blocks(&template.body)
        .into_iter()
        .filter_map(|block| {
            let heading = block.heading?;
            (normalize_title(&block.title) != normalize_title(NOTES_TITLE)).then_some(
                TemplateSection {
                    heading,
                    title: block.title,
                    starting_content: block.body,
                },
            )
        })
        .collect()
}

/// True when the template enforces its structure and has at least one heading to enforce.
pub fn is_structured(template: &Template) -> bool {
    template.enforce_structure && !template_sections(template).is_empty()
}

fn is_section_empty(content: &str, section: &TemplateSection) -> bool {
    let trimmed = content.trim();
    trimmed.is_empty()
        || (!section.starting_content.is_empty() && trimmed == section.starting_content.trim())
}

/// With Allow Empty Headers, removes template sections that are blank or still hold the template's
/// starting content. Everything else is kept as written.
pub fn drop_empty_sections(template: &Template, description: &str) -> String {
    if !is_structured(template) || !template.allow_empty_headers {
        return description.to_string();
    }
    let sections = template_sections(template);
    let mut parts: Vec<String> = Vec::new();
    for block in split_heading_blocks(description) {
        match block.heading {
            None => {
                if !block.body.is_empty() {
                    parts.push(block.body);
                }
            }
            Some(heading) => {
                let section = sections
                    .iter()
                    .find(|s| normalize_title(&s.title) == normalize_title(&block.title));
                if section.is_some_and(|s| is_section_empty(&block.body, s)) {
                    continue;
                }
                if block.body.is_empty() {
                    parts.push(heading);
                } else {
                    parts.push(format!("{heading}\n\n{}", block.body));
                }
            }
        }
    }
    if parts.is_empty() {
        String::new()
    } else {
        format!("{}\n", parts.join("\n\n"))
    }
}

/// Describes how a description strays from its structured template: unknown headings, and missing
/// sections when empty ones must stay. Empty when it follows the template.
pub fn structure_warnings(template: &Template, description: &str) -> Vec<String> {
    if !is_structured(template) {
        return Vec::new();
    }
    let sections = template_sections(template);
    let mut warnings = Vec::new();
    let mut present: Vec<String> = Vec::new();
    for block in split_heading_blocks(description) {
        if block.heading.is_none() {
            continue;
        }
        let title = normalize_title(&block.title);
        let known = title == normalize_title(NOTES_TITLE)
            || sections.iter().any(|s| normalize_title(&s.title) == title);
        if !known {
            warnings.push(format!(
                "Unknown section '{}': template '{}' has no such heading; the app shows it under {NOTES_TITLE}.",
                block.title, template.id
            ));
        }
        present.push(title);
    }
    if !template.allow_empty_headers && !description.trim().is_empty() {
        for section in &sections {
            if !present.contains(&normalize_title(&section.title)) {
                warnings.push(format!(
                    "Missing section '{}' required by template '{}'.",
                    section.title, template.id
                ));
            }
        }
    }
    warnings
}

#[cfg(test)]
mod tests {
    use super::*;

    fn structured(body: &str, allow_empty_headers: bool) -> Template {
        Template {
            id: "bug".to_string(),
            name: "Bug".to_string(),
            title_prefix: None,
            default_type: None,
            default_status: None,
            default_priority: None,
            default_labels: Vec::new(),
            body: body.to_string(),
            discard_untouched_body: false,
            enforce_structure: true,
            allow_empty_headers,
            default_subproject: None,
            checks: Vec::new(),
        }
    }

    #[test]
    fn sections_skip_notes_and_code_fences() {
        let template = structured(
            "## Steps\n1. \n\n```\n# not a heading\n```\n## Expected\n\n## Notes\n",
            false,
        );
        let sections = template_sections(&template);
        let titles: Vec<&str> = sections.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, vec!["Steps", "Expected"]);
        assert_eq!(
            sections[0].starting_content,
            "1. \n\n```\n# not a heading\n```"
        );
    }

    #[test]
    fn drops_blank_and_untouched_sections_only_when_allowed() {
        let body = "## Steps\n1. \n\n## Expected\n\n## Actual\n";
        let description = "## Steps\n1.\n\n## Expected\nIt works.\n\n## Actual\n";
        assert_eq!(
            drop_empty_sections(&structured(body, true), description),
            "## Expected\n\nIt works.\n"
        );
        assert_eq!(
            drop_empty_sections(&structured(body, false), description),
            description
        );
    }

    #[test]
    fn warns_on_unknown_and_missing_sections() {
        let body = "## Steps\n\n## Expected\n";
        let description = "## Steps\nA\n\n## Extra\nB\n\n## Notes\nC\n";
        let warnings = structure_warnings(&structured(body, false), description);
        assert_eq!(warnings.len(), 2);
        assert!(warnings[0].contains("Unknown section 'Extra'"));
        assert!(warnings[1].contains("Missing section 'Expected'"));
        assert!(
            structure_warnings(&structured(body, true), description)
                .iter()
                .all(|w| !w.contains("Missing"))
        );
    }
}
