use crate::types::{AuditReport, SecurityFinding};
use chrono::Utc;
use std::fs;
use std::path::Path;

/// Defensive-only local security & hardening auditor.
/// Strictly scoped to the user's own local workspace and Kaelox data directory.
pub fn run_local_audit(workspace_dir: &Path, data_dir: &Path, vault_file: &Path) -> AuditReport {
    let mut findings = Vec::new();
    let mut checks_run = 0u32;

    // 1. Vault file permissions check (Unix)
    checks_run += 1;
    if vault_file.exists() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(vault_file) {
                let mode = meta.permissions().mode() & 0o777;
                if mode & 0o077 != 0 {
                    findings.push(SecurityFinding {
                        id: "VAULT_PERMS_WIDE".to_string(),
                        severity: "high".to_string(),
                        category: "permissions".to_string(),
                        target: vault_file.display().to_string(),
                        summary: format!("Vault file permissions are {:o}; group/other can access.", mode),
                        remediation: "Run `chmod 600` on vault.enc.json.".to_string(),
                    });
                }
            }
        }
    } else {
        findings.push(SecurityFinding {
            id: "VAULT_UNINITIALIZED".to_string(),
            severity: "low".to_string(),
            category: "vault".to_string(),
            target: vault_file.display().to_string(),
            summary: "Zero-Knowledge Vault has not been initialized yet.".to_string(),
            remediation: "Unlock/initialize the Vault in the Cockpit HUD to store secrets with AES-256-GCM + Argon2id.".to_string(),
        });
    }

    // 2. Check for plaintext .env files inside workspace
    checks_run += 1;
    let env_path = workspace_dir.join(".env");
    if env_path.exists() {
        findings.push(SecurityFinding {
            id: "PLAINTEXT_ENV_PRESENT".to_string(),
            severity: "medium".to_string(),
            category: "secrets".to_string(),
            target: env_path.display().to_string(),
            summary: "A plaintext .env file exists in the local workspace root.".to_string(),
            remediation: "Migrate sensitive keys into the Kaelox Zero-Knowledge Vault and keep .env in .gitignore.".to_string(),
        });
    }

    // 3. Recursive bounded local scan for hardcoded secret patterns (skips build/cache/lock/test files)
    checks_run += 1;
    let mut visited = 0usize;
    let mut stack = vec![workspace_dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if visited >= 200 {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            if visited >= 200 {
                break;
            }
            let p = entry.path();
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if p.is_dir() {
                if matches!(
                    name,
                    "target"
                        | "node_modules"
                        | ".venv"
                        | ".git"
                        | "dist"
                        | "__pycache__"
                        | ".kaelox-data"
                        | "tests"
                ) {
                    continue;
                }
                stack.push(p);
                continue;
            }
            if !p.is_file() {
                continue;
            }
            if matches!(
                name,
                "package-lock.json"
                    | "Cargo.lock"
                    | "pnpm-lock.yaml"
                    | "yarn.lock"
                    | "uv.lock"
                    | "security_auditor.rs"
                    | "security_scanner.py"
            ) {
                continue;
            }
            if let Ok(meta) = p.metadata() {
                if meta.len() > 256 * 1024 {
                    continue;
                }
            }
            visited += 1;
            if let Ok(content) = fs::read_to_string(&p) {
                if has_token_with_prefix(&content, "sk-", 24, true) {
                    findings.push(SecurityFinding {
                        id: "SECRET_PATTERN_FOUND".to_string(),
                        severity: "high".to_string(),
                        category: "secrets".to_string(),
                        target: p.display().to_string(),
                        summary: "Possible OpenAI-style secret key detected in local file.".to_string(),
                        remediation: "Remove hardcoded credential and move it into the encrypted Kaelox Vault.".to_string(),
                    });
                }
                if has_token_with_prefix(&content, "ghp_", 24, false) {
                    findings.push(SecurityFinding {
                        id: "SECRET_PATTERN_FOUND".to_string(),
                        severity: "high".to_string(),
                        category: "secrets".to_string(),
                        target: p.display().to_string(),
                        summary: "Possible GitHub personal access token detected in local file.".to_string(),
                        remediation: "Remove hardcoded credential and move it into the encrypted Kaelox Vault.".to_string(),
                    });
                }
                if has_aws_access_key(&content) {
                    findings.push(SecurityFinding {
                        id: "SECRET_PATTERN_FOUND".to_string(),
                        severity: "high".to_string(),
                        category: "secrets".to_string(),
                        target: p.display().to_string(),
                        summary: "Possible AWS access key detected in local file.".to_string(),
                        remediation: "Remove hardcoded credential and move it into the encrypted Kaelox Vault.".to_string(),
                    });
                }
                if has_private_key_block(&content) {
                    findings.push(SecurityFinding {
                        id: "SECRET_PATTERN_FOUND".to_string(),
                        severity: "high".to_string(),
                        category: "secrets".to_string(),
                        target: p.display().to_string(),
                        summary: "Embedded private key block detected in local file.".to_string(),
                        remediation: "Remove hardcoded credential and move it into the encrypted Kaelox Vault.".to_string(),
                    });
                }
            }
        }
    }

    // 3b. Dependency lockfile hygiene check
    checks_run += 1;
    let cargo_toml = workspace_dir.join("core-rust/Cargo.toml");
    let cargo_lock = workspace_dir.join("core-rust/Cargo.lock");
    if cargo_toml.exists() && !cargo_lock.exists() {
        findings.push(SecurityFinding {
            id: "MISSING_CARGO_LOCK".to_string(),
            severity: "low".to_string(),
            category: "supply_chain".to_string(),
            target: cargo_toml.display().to_string(),
            summary: "Cargo.lock missing for deterministic Rust dependency pinning.".to_string(),
            remediation: "Run `cargo build` or `cargo generate-lockfile` inside core-rust/.".to_string(),
        });
    }

    // 4. Data directory existence & permissions
    checks_run += 1;
    if data_dir.exists() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(data_dir) {
                let mode = meta.permissions().mode() & 0o777;
                if mode & 0o007 != 0 {
                    findings.push(SecurityFinding {
                        id: "DATA_DIR_WORLD_ACCESS".to_string(),
                        severity: "medium".to_string(),
                        category: "permissions".to_string(),
                        target: data_dir.display().to_string(),
                        summary: format!("Data directory is world-accessible ({:o}).", mode),
                        remediation: "Restrict directory with `chmod 700`.".to_string(),
                    });
                }
            }
        }
    }

    // 5. Ensure loopback binding invariant check
    checks_run += 1;
    let host = std::env::var("KAELOX_HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    if host == "0.0.0.0" {
        findings.push(SecurityFinding {
            id: "WIDE_BIND_HOST".to_string(),
            severity: "high".to_string(),
            category: "network".to_string(),
            target: host,
            summary: "Kaelox core daemon is configured to bind all interfaces (0.0.0.0).".to_string(),
            remediation: "Bind to 127.0.0.1 and use encrypted P2P sync for LAN peers.".to_string(),
        });
    }

    let penalty: u32 = findings
        .iter()
        .map(|f| match f.severity.as_str() {
            "critical" => 35,
            "high" => 20,
            "medium" => 10,
            _ => 3,
        })
        .sum();

    AuditReport {
        timestamp_ms: Utc::now().timestamp_millis(),
        scope: format!("local-only: {}", workspace_dir.display()),
        checks_run,
        score: 100u32.saturating_sub(penalty),
        findings,
    }
}

fn has_token_with_prefix(text: &str, prefix: &str, min_tail_len: usize, allow_dash: bool) -> bool {
    let bytes = text.as_bytes();
    let mut start = 0;
    while let Some(rel) = text[start..].find(prefix) {
        let idx = start + rel;
        let prev_ok = idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric();
        let after = idx + prefix.len();
        if prev_ok && after < bytes.len() {
            let mut count = 0usize;
            for &b in &bytes[after..] {
                if b.is_ascii_alphanumeric() || b == b'_' || (allow_dash && b == b'-') {
                    count += 1;
                } else {
                    break;
                }
            }
            if count >= min_tail_len {
                return true;
            }
        }
        start = after;
    }
    false
}

fn has_aws_access_key(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut start = 0;
    while let Some(rel) = text[start..].find("AKIA") {
        let idx = start + rel;
        let prev_ok = idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric();
        let after = idx + 4;
        if prev_ok && after + 16 <= bytes.len() {
            let slice = &bytes[after..after + 16];
            let all_ok = slice
                .iter()
                .all(|&b| b.is_ascii_uppercase() || b.is_ascii_digit());
            let end_ok = after + 16 == bytes.len() || !bytes[after + 16].is_ascii_alphanumeric();
            if all_ok && end_ok {
                return true;
            }
        }
        start = after;
    }
    false
}

fn has_private_key_block(text: &str) -> bool {
    let header = "-----BEGIN PRIVATE KEY-----";
    if let Some(idx) = text.find(header) {
        let rest = text[idx + header.len()..].trim_start();
        let first_line = rest.lines().next().unwrap_or("");
        return first_line.len() >= 32
            && first_line
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=');
    }
    false
}
