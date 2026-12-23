//! Installed font families for the Mind Palace font menu.
//! Read from the Windows font registry (machine-wide and per-user installs) with `reg query`,
//! then reduced to family names: "Segoe UI Bold Italic (TrueType)" -> "Segoe UI".

use std::collections::BTreeSet;

// Only the four basic styles are dropped: on Windows "Segoe UI Light" or "Arial Black"
// are font families of their own and work as CSS font-family names.
const STYLE_WORDS: &[&str] = &["Regular", "Bold", "Italic", "Oblique"];

/// Turns one registry value name into font family names.
pub fn family_names(value_name: &str) -> Vec<String> {
    let mut name = value_name.trim();
    if let Some(index) = name.rfind(" (") {
        if name.ends_with(')') {
            name = &name[..index];
        }
    }
    name.split(" & ")
        .filter_map(|part| {
            let mut words: Vec<&str> = part.split_whitespace().collect();
            while words.len() > 1 && words.last().is_some_and(|word| STYLE_WORDS.contains(word)) {
                words.pop();
            }
            let family = words.join(" ");
            let valid = !family.is_empty()
                && family.len() <= 100
                && family
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.' | '&' | '\'' | '+'));
            valid.then_some(family)
        })
        .collect()
}

/// Value names from `reg query` output lines such as "    Arial (TrueType)    REG_SZ    arial.ttf".
pub fn value_names(output: &str) -> Vec<String> {
    output
        .lines()
        .filter_map(|line| line.find("    REG_").map(|index| line[..index].trim().to_string()))
        .filter(|name| !name.is_empty())
        .collect()
}

#[cfg(windows)]
fn query(root: &str) -> String {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("reg")
        .args(["query", &format!(r"{root}\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts")])
        .creation_flags(0x0800_0000)
        .output()
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .unwrap_or_default()
}

#[tauri::command]
pub async fn list_system_fonts() -> Result<Vec<String>, String> {
    #[cfg(windows)]
    {
        let mut families = BTreeSet::new();
        for root in ["HKLM", "HKCU"] {
            for value in value_names(&query(root)) {
                families.extend(family_names(&value));
            }
        }
        Ok(families.into_iter().collect())
    }
    #[cfg(not(windows))]
    {
        Ok(BTreeSet::<String>::new().into_iter().collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reduces_registry_names_to_families() {
        assert_eq!(family_names("Segoe UI Bold Italic (TrueType)"), vec!["Segoe UI"]);
        assert_eq!(family_names("Segoe UI Light (TrueType)"), vec!["Segoe UI Light"]);
        assert_eq!(family_names("Cambria & Cambria Math (TrueType)"), vec!["Cambria", "Cambria Math"]);
        assert_eq!(family_names("Bahnschrift (TrueType)"), vec!["Bahnschrift"]);
        assert_eq!(family_names("Arial Black (TrueType)"), vec!["Arial Black"]);
        assert!(family_names("Bad\"Name (TrueType)").is_empty());
    }

    #[test]
    fn reads_value_names_from_reg_output() {
        let output = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts\r\n    Arial (TrueType)    REG_SZ    arial.ttf\r\n    Consolas Bold (TrueType)    REG_SZ    consolab.ttf\r\n";
        assert_eq!(value_names(output), vec!["Arial (TrueType)", "Consolas Bold (TrueType)"]);
    }
}
