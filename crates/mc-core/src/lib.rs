//! mc-core: Pure domain logic for the Minecraft Server Dashboard.
//! Contains state machine, security validators, RBAC types, and shared models.

use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

/// Server lifecycle states per SPEC §2.2.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ServerState {
    Stopped,
    Starting,
    Running,
    CountingDown,
    Stopping,
    Restarting,
    Crashed,
    Unknown,
}

/// Role hierarchy: 天 > 地 > 玄 > 黃 
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Huang = 1,
    Xuan = 2,
    Di = 3,
    Tian = 4,
}

impl Role {
    pub fn can_force_kill(self) -> bool {
        self >= Role::Di
    }

    pub fn can_manage_backups(self) -> bool {
        self >= Role::Di
    }

    pub fn can_operate_power(self) -> bool {
        self >= Role::Xuan
    }

    pub fn can_manage_users(self) -> bool {
        self >= Role::Tian
    }

    pub fn daily_register_limit(self) -> u8 {
        match self {
            Role::Tian => u8::MAX,
            Role::Di => 3,
            Role::Xuan => 1,
            Role::Huang => 0,
        }
    }
}

/// Public snapshot pushed to frontend via REST/WebSocket.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerStatusSnapshot {
    pub server_id: String,
    pub display_name: String,
    pub state: ServerState,
    pub maintenance_mode: bool,
    /// Unix epoch milliseconds when start button cooldown ends, if active.
    pub cooldown_until_ms: Option<u64>,
    /// Unix epoch milliseconds when countdown ends, if active.
    pub countdown_until_ms: Option<u64>,
    /// Whether the last/pending stop was initiated manually (prevents false crash report).
    pub expected_exit: bool,
}

/// Validates `server_id` against strict whitelist `[a-zA-Z0-9_-]+`.
pub fn is_valid_server_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Resolves `relative` under `root` and rejects any path traversal (`..`, root prefixes).
pub fn safe_join_under(root: &Path, relative: &Path) -> Option<PathBuf> {
    if relative.is_absolute() {
        return None;
    }
    let mut out = PathBuf::from(root);
    for comp in relative.components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(out)
}

/// Basic guard against newline injection, overly long commands, and `execute ... run ...` bypasses.
pub fn validate_console_command(cmd: &str, role: Role) -> Result<&str, &'static str> {
    let trimmed = cmd.trim();
    if trimmed.is_empty() {
        return Err("指令不可為空");
    }
    if trimmed.len() > 512 {
        return Err("指令長度超過上限 (512)");
    }
    if cmd.contains('\r') || cmd.contains('\n') {
        return Err("指令不可包含換行符號");
    }
    if role < Role::Di {
        return Err("目前權限不可執行控制台指令");
    }
    if role < Role::Tian {
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("execute ") && lower.contains(" run ") {
            return Err("非天級權限禁止執行 execute ... run ... 包裝指令");
        }
    }
    Ok(trimmed)
}

/// Escapes a CSV cell to prevent Excel formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).
pub fn sanitize_csv_cell(value: &str) -> String {
    let needs_prefix = value
        .chars()
        .next()
        .is_some_and(|c| matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r'));
    let safe = if needs_prefix {
        format!("'{value}")
    } else {
        value.to_string()
    };
    let escaped = safe.replace('"', "\"\"");
    format!("\"{escaped}\"")
}

/// Returns true if the UUID matches the Floodgate Bedrock prefix.
pub fn is_bedrock_floodgate_uuid(uuid: &str) -> bool {
    uuid.to_ascii_lowercase()
        .starts_with("00000000-0000-0000-0009-")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_id_whitelist() {
        assert!(is_valid_server_id("survival_01"));
        assert!(is_valid_server_id("modded-main"));
        assert!(!is_valid_server_id("../evil"));
        assert!(!is_valid_server_id(""));
        assert!(!is_valid_server_id("a/b"));
    }

    #[test]
    fn safe_join_blocks_traversal() {
        let root = Path::new("data/servers/main");
        assert!(safe_join_under(root, Path::new("world/level.dat")).is_some());
        assert!(safe_join_under(root, Path::new("../other/secret")).is_none());
    }

    #[test]
    fn command_guard_blocks_injection_and_execute() {
        assert!(validate_console_command("list\nstop", Role::Tian).is_err());
        assert!(validate_console_command("execute as @a run stop", Role::Di).is_err());
        assert!(validate_console_command("list", Role::Xuan).is_err());
        assert!(validate_console_command("list", Role::Di).is_ok());
    }

    #[test]
    fn csv_formula_injection_escaped() {
        assert_eq!(sanitize_csv_cell("=CMD()"), "\"'=CMD()\"");
        assert_eq!(sanitize_csv_cell("normal"), "\"normal\"");
    }

    #[test]
    fn floodgate_uuid_detection() {
        assert!(is_bedrock_floodgate_uuid(
            "00000000-0000-0000-0009-01f3a4b5c6d7"
        ));
        assert!(!is_bedrock_floodgate_uuid(
            "550e8400-e29b-41d4-a716-446655440000"
        ));
    }
}
pub mod backup_files;
pub mod server_creator;
pub mod world_profiles;
pub mod server_process;
pub mod telemetry;
