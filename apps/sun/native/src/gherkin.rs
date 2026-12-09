//! A small Gherkin reader for the acceptance tests view: features, rules, backgrounds, scenarios, outlines with
//! their example rows, steps and tags, each with its line number. English keywords, as behave uses by default; a
//! `# language:` other than English is reported rather than guessed at. Nothing is executed or rewritten here -
//! behave runs the files; this only says what is in them, so the view can list scenarios before anything has run
//! and attach behave's results to the right line.

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub line: usize,
    /// As written: Given, When, Then, And, But or *.
    pub keyword: String,
    /// given, when or then - And/But/* take the kind of the step before them.
    pub kind: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExampleRow {
    pub line: usize,
    pub cells: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Examples {
    pub line: usize,
    pub name: String,
    pub tags: Vec<String>,
    pub header: Vec<String>,
    pub rows: Vec<ExampleRow>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Scenario {
    pub line: usize,
    /// "Scenario", "Scenario Outline", "Example", "Scenario Template".
    pub keyword: String,
    pub name: String,
    pub tags: Vec<String>,
    pub description: String,
    pub steps: Vec<Step>,
    pub outline: bool,
    pub examples: Vec<Examples>,
    /// The rule this scenario sits under, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Feature {
    pub line: usize,
    pub name: String,
    pub tags: Vec<String>,
    pub description: String,
    pub background: Vec<Step>,
    pub scenarios: Vec<Scenario>,
    /// The feature's category, for grouping the acceptance tests view (asked for: "a custom field on features called
    /// category"): a `# category: Payments / Refunds` comment above or under the `Feature:` line, or a feature tag
    /// `@category:Payments`. A `/` makes levels: Payments, then Refunds under it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// What could not be read: a language other than English, or no `Feature:` line at all.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub problems: Vec<String>,
}

const SCENARIO_WORDS: [(&str, bool); 5] =
    [("Scenario Outline", true), ("Scenario Template", true), ("Scenario", false), ("Example", false), ("Examples", false)];

fn keyword_line<'a>(line: &'a str, word: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(word)?;
    rest.strip_prefix(':').map(str::trim)
}

fn step_keyword(line: &str) -> Option<(&'static str, &str)> {
    for word in ["Given", "When", "Then", "And", "But"] {
        if let Some(rest) = line.strip_prefix(word) {
            if rest.starts_with(' ') || rest.starts_with('\t') {
                return Some((word, rest.trim()));
            }
        }
    }
    line.strip_prefix("* ").map(|rest| ("*", rest.trim()))
}

fn table_cells(line: &str) -> Vec<String> {
    let inner = line.trim().trim_start_matches('|');
    let inner = inner.strip_suffix('|').unwrap_or(inner);
    let mut cells = Vec::new();
    let mut cell = String::new();
    let mut chars = inner.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' => match chars.next() {
                Some('|') => cell.push('|'),
                Some('n') => cell.push('\n'),
                Some(other) => {
                    cell.push('\\');
                    cell.push(other);
                }
                None => cell.push('\\'),
            },
            '|' => {
                cells.push(cell.trim().to_string());
                cell.clear();
            }
            other => cell.push(other),
        }
    }
    cells.push(cell.trim().to_string());
    cells
}

enum Block {
    Feature,
    Background,
    Scenario,
    Examples,
}

/// A category as levels joined by " / ": spaces around each level trimmed, empty levels dropped.
pub fn category_path(text: &str) -> String {
    text.split('/').map(str::trim).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" / ")
}

pub fn parse(text: &str) -> Feature {
    let mut feature = Feature::default();
    let mut found_feature = false;
    let mut pending_tags: Vec<String> = Vec::new();
    let mut block = Block::Feature;
    let mut rule: Option<String> = None;
    let mut last_kind = "given".to_string();
    let mut in_doc: Option<&str> = None;
    let mut description_open = false;

    for (index, raw) in text.lines().enumerate() {
        let number = index + 1;
        let line = raw.trim();
        if let Some(fence) = in_doc {
            if line.starts_with(fence) {
                in_doc = None;
            }
            continue;
        }
        if line.starts_with("\"\"\"") || line.starts_with("```") {
            in_doc = Some(if line.starts_with("\"\"\"") { "\"\"\"" } else { "```" });
            continue;
        }
        if line.is_empty() {
            continue;
        }
        if let Some(comment) = line.strip_prefix('#') {
            let comment = comment.trim();
            // Only in the feature's header: a comment inside a scenario is the scenario's business.
            if feature.scenarios.is_empty() && feature.background.is_empty() {
                let lower = comment.to_lowercase();
                if let Some(at) = ["category:", "category ="].iter().find_map(|k| lower.strip_prefix(k).map(|_| k.len())) {
                    let value = comment[at..].trim();
                    if !value.is_empty() && feature.category.is_none() {
                        feature.category = Some(category_path(value));
                    }
                }
            }
            if let Some(lang) = comment.strip_prefix("language:") {
                let lang = lang.trim();
                if !lang.eq_ignore_ascii_case("en") {
                    feature.problems.push(format!(
                        "Written in language \"{lang}\": only English keywords are read here, so scenarios may be missing from this list. Results from behave still show."
                    ));
                }
            }
            continue;
        }
        if line.starts_with('@') {
            pending_tags.extend(line.split_whitespace().take_while(|t| !t.starts_with('#')).filter(|t| t.starts_with('@')).map(String::from));
            continue;
        }
        if let Some(name) = keyword_line(line, "Feature") {
            found_feature = true;
            feature.line = number;
            feature.name = name.to_string();
            feature.tags = std::mem::take(&mut pending_tags);
            if feature.category.is_none() {
                feature.category = feature.tags.iter().find_map(|t| {
                    let rest = t.strip_prefix('@')?;
                    let lower = rest.to_lowercase();
                    let value = lower.strip_prefix("category:").or_else(|| lower.strip_prefix("category=")).map(|_| &rest[9..])?;
                    (!value.trim().is_empty()).then(|| category_path(&value.replace('_', " ")))
                });
            }
            block = Block::Feature;
            description_open = true;
            continue;
        }
        if let Some(name) = keyword_line(line, "Rule") {
            rule = Some(name.to_string());
            pending_tags.clear();
            block = Block::Feature;
            description_open = false;
            continue;
        }
        if keyword_line(line, "Background").is_some() {
            block = Block::Background;
            last_kind = "given".into();
            description_open = false;
            pending_tags.clear();
            continue;
        }
        // "Examples:" means a table of an outline when one is open; behave also accepts "Example:" as a scenario.
        if let Some(name) = keyword_line(line, "Examples").or_else(|| keyword_line(line, "Scenarios")) {
            if let Some(last) = feature.scenarios.last_mut() {
                if last.outline {
                    last.examples.push(Examples { line: number, name: name.to_string(), tags: std::mem::take(&mut pending_tags), header: Vec::new(), rows: Vec::new() });
                    block = Block::Examples;
                    description_open = false;
                    continue;
                }
            }
        }
        let mut opened = false;
        for (word, outline) in SCENARIO_WORDS {
            if let Some(name) = keyword_line(line, word) {
                feature.scenarios.push(Scenario {
                    line: number,
                    keyword: word.to_string(),
                    name: name.to_string(),
                    tags: std::mem::take(&mut pending_tags),
                    description: String::new(),
                    steps: Vec::new(),
                    outline,
                    examples: Vec::new(),
                    rule: rule.clone(),
                });
                block = Block::Scenario;
                last_kind = "given".into();
                description_open = true;
                opened = true;
                break;
            }
        }
        if opened {
            continue;
        }
        if let Some((word, rest)) = step_keyword(line) {
            description_open = false;
            let kind = match word {
                "Given" => "given",
                "When" => "when",
                "Then" => "then",
                _ => last_kind.as_str(),
            }
            .to_string();
            last_kind = kind.clone();
            let step = Step { line: number, keyword: word.to_string(), kind, text: rest.to_string() };
            match block {
                Block::Background => feature.background.push(step),
                Block::Scenario => {
                    if let Some(s) = feature.scenarios.last_mut() {
                        s.steps.push(step);
                    }
                }
                _ => {}
            }
            continue;
        }
        if line.starts_with('|') {
            if let (Block::Examples, Some(s)) = (&block, feature.scenarios.last_mut()) {
                if let Some(ex) = s.examples.last_mut() {
                    let cells = table_cells(line);
                    if ex.header.is_empty() {
                        ex.header = cells;
                    } else {
                        ex.rows.push(ExampleRow { line: number, cells });
                    }
                }
            }
            continue;
        }
        if description_open {
            let target = match block {
                Block::Scenario => feature.scenarios.last_mut().map(|s| &mut s.description),
                Block::Feature => Some(&mut feature.description),
                _ => None,
            };
            if let Some(text) = target {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(line);
            }
        }
    }
    if !found_feature {
        feature.problems.push("No \"Feature:\" line was found in this file.".into());
    }
    feature
}

/// An outline's steps with one example row filled in - what behave runs and names in its results.
pub fn fill(text: &str, header: &[String], row: &[String]) -> String {
    let mut out = text.to_string();
    for (name, value) in header.iter().zip(row) {
        out = out.replace(&format!("<{name}>"), value);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\
# a comment
@payments @smoke
Feature: Refunds
  As a cashier
  I want to refund

  Background:
    Given a till is open

  @fast
  Scenario: Full refund
    Given a sale of 10.00
    When I refund it
    And I print the receipt
    Then the balance is 0
    \"\"\"
    Scenario: not real
    \"\"\"

  Rule: partial refunds

  Scenario Outline: Partial refund of <amount>
    Given a sale of <total>
    When I refund <amount>
    Then the balance is <left>

    @eu
    Examples: Euro
      | total | amount | left |
      | 10    | 4      | 6    |
      | 5     | 5      | 0    |
";

    #[test]
    fn reads_features_scenarios_steps_tags_and_examples() {
        let f = parse(SAMPLE);
        assert_eq!(f.name, "Refunds");
        assert_eq!(f.line, 3);
        assert_eq!(f.tags, vec!["@payments", "@smoke"]);
        assert_eq!(f.description, "As a cashier\nI want to refund");
        assert_eq!(f.background.len(), 1);
        assert_eq!(f.scenarios.len(), 2);
        let first = &f.scenarios[0];
        assert_eq!((first.line, first.name.as_str(), first.tags.clone()), (11, "Full refund", vec!["@fast".to_string()]));
        assert_eq!(first.steps.len(), 4, "the doc string's 'Scenario:' line is not a scenario");
        assert_eq!(first.steps[2].kind, "when", "And takes the kind before it");
        let outline = &f.scenarios[1];
        assert!(outline.outline);
        assert_eq!(outline.rule.as_deref(), Some("partial refunds"));
        assert_eq!(outline.examples[0].header, vec!["total", "amount", "left"]);
        assert_eq!(outline.examples[0].rows.len(), 2);
        assert_eq!(outline.examples[0].rows[1].line, 31);
        assert_eq!(outline.examples[0].tags, vec!["@eu"]);
        assert_eq!(fill(&outline.steps[1].text, &outline.examples[0].header, &outline.examples[0].rows[0].cells), "I refund 4");
        assert!(f.problems.is_empty());
    }

    #[test]
    fn reads_a_category_from_a_comment_or_a_tag() {
        let f = parse("# category: Payments /Refunds\nFeature: R\n  Scenario: S\n    # category: not this\n    Given x\n");
        assert_eq!(f.category.as_deref(), Some("Payments / Refunds"));
        let f = parse("@slow @category:Card_payments\nFeature: R\n");
        assert_eq!(f.category.as_deref(), Some("Card payments"));
        let f = parse("@CATEGORY=Ops\nFeature: R\n");
        assert_eq!(f.category.as_deref(), Some("Ops"));
        assert_eq!(parse("Feature: R\n").category, None);
    }

    #[test]
    fn says_what_it_cannot_read() {
        assert!(!parse("# language: fr\nFonctionnalité: x\n").problems.is_empty());
        assert!(!parse("just text\n").problems.is_empty());
        assert_eq!(table_cells("| a \\| b | c |"), vec!["a | b", "c"]);
    }
}
