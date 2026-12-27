use crate::types::{VaultSecretEntry, VaultStatus};
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use thiserror::Error;
use zeroize::{Zeroize, Zeroizing};

const NONCE_LEN: usize = 12;
const SALT_LEN: usize = 16;
const KEY_LEN: usize = 32;

#[derive(Debug, Error)]
pub enum VaultError {
    #[error("vault is locked; unlock with master passphrase first")]
    Locked,
    #[error("invalid passphrase or corrupted vault ciphertext")]
    AuthFailed,
    #[error("secret key '{0}' not found")]
    NotFound(String),
    #[error("invalid secret key name (must be non-empty, <= 128 chars)")]
    InvalidKey,
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("crypto error: {0}")]
    Crypto(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredSecret {
    value: String,
    category: String,
    updated_at_ms: i64,
}

impl Drop for StoredSecret {
    fn drop(&mut self) {
        self.value.zeroize();
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct VaultDiskEnvelope {
    version: u32,
    cipher: String,
    kdf: String,
    salt_b64: String,
    nonce_b64: String,
    ciphertext_b64: String,
    secret_count: usize,
}

struct UnlockedState {
    key: Zeroizing<[u8; KEY_LEN]>,
    salt: [u8; SALT_LEN],
    secrets: BTreeMap<String, StoredSecret>,
}

/// Zero-Knowledge local encrypted vault using AES-256-GCM + Argon2id.
/// Plaintext secrets only exist in memory while unlocked and are zeroized on lock/drop.
pub struct ZeroKnowledgeVault {
    path: PathBuf,
    state: RwLock<Option<UnlockedState>>,
    cached_count: RwLock<usize>,
}

impl ZeroKnowledgeVault {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let initial_count = Self::read_envelope(&path)
            .map(|env| env.secret_count)
            .unwrap_or(0);
        Self {
            path,
            state: RwLock::new(None),
            cached_count: RwLock::new(initial_count),
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn status(&self) -> VaultStatus {
        let unlocked = self.state.read().map(|s| s.is_some()).unwrap_or(false);
        let secret_count = if unlocked {
            self.state
                .read()
                .ok()
                .and_then(|s| s.as_ref().map(|u| u.secrets.len()))
                .unwrap_or(0)
        } else {
            self.cached_count.read().map(|c| *c).unwrap_or(0)
        };
        VaultStatus {
            initialized: self.path.exists(),
            unlocked,
            secret_count,
            cipher: "AES-256-GCM".to_string(),
            kdf: "Argon2id".to_string(),
        }
    }

    /// Initializes a new vault or unlocks an existing one with the given master passphrase.
    pub fn unlock(&self, passphrase: &str) -> Result<VaultStatus, VaultError> {
        if passphrase.len() < 6 {
            return Err(VaultError::Crypto(
                "passphrase must be at least 6 characters".to_string(),
            ));
        }

        if self.path.exists() {
            let env = Self::read_envelope(&self.path)?;
            let salt_vec = B64
                .decode(env.salt_b64)
                .map_err(|e| VaultError::Crypto(e.to_string()))?;
            let nonce_vec = B64
                .decode(env.nonce_b64)
                .map_err(|e| VaultError::Crypto(e.to_string()))?;
            let ciphertext = B64
                .decode(env.ciphertext_b64)
                .map_err(|e| VaultError::Crypto(e.to_string()))?;

            if salt_vec.len() != SALT_LEN || nonce_vec.len() != NONCE_LEN {
                return Err(VaultError::AuthFailed);
            }
            let mut salt = [0u8; SALT_LEN];
            salt.copy_from_slice(&salt_vec);

            let key = Self::derive_key(passphrase, &salt)?;
            let cipher = Aes256Gcm::new_from_slice(&*key)
                .map_err(|e| VaultError::Crypto(e.to_string()))?;
            let nonce = Nonce::from_slice(&nonce_vec);
            let plaintext = Zeroizing::new(
                cipher
                    .decrypt(nonce, ciphertext.as_ref())
                    .map_err(|_| VaultError::AuthFailed)?,
            );
            let secrets: BTreeMap<String, StoredSecret> = serde_json::from_slice(&plaintext)?;
            let count = secrets.len();

            if let Ok(mut guard) = self.state.write() {
                *guard = Some(UnlockedState { key, salt, secrets });
            }
            if let Ok(mut c) = self.cached_count.write() {
                *c = count;
            }
        } else {
            let mut salt = [0u8; SALT_LEN];
            rand::thread_rng().fill_bytes(&mut salt);
            let key = Self::derive_key(passphrase, &salt)?;
            let unlocked = UnlockedState {
                key,
                salt,
                secrets: BTreeMap::new(),
            };
            self.persist(&unlocked)?;
            if let Ok(mut guard) = self.state.write() {
                *guard = Some(unlocked);
            }
            if let Ok(mut c) = self.cached_count.write() {
                *c = 0;
            }
        }

        Ok(self.status())
    }

    /// Locks the vault and drops/zeroizes the in-memory key and plaintext secrets.
    pub fn lock(&self) -> VaultStatus {
        if let Ok(mut guard) = self.state.write() {
            if let Some(ref st) = *guard {
                if let Ok(mut c) = self.cached_count.write() {
                    *c = st.secrets.len();
                }
            }
            *guard = None;
        }
        self.status()
    }

    pub fn set_secret(
        &self,
        key: impl Into<String>,
        value: impl Into<String>,
        category: impl Into<String>,
    ) -> Result<VaultSecretEntry, VaultError> {
        let key = key.into();
        if key.trim().is_empty() || key.len() > 128 {
            return Err(VaultError::InvalidKey);
        }
        let value = value.into();
        let category = {
            let c = category.into();
            if c.trim().is_empty() {
                "general".to_string()
            } else {
                c
            }
        };
        let now = Utc::now().timestamp_millis();
        let preview = mask_secret(&value);

        let mut guard = self.state.write().map_err(|_| VaultError::Locked)?;
        let st = guard.as_mut().ok_or(VaultError::Locked)?;
        st.secrets.insert(
            key.clone(),
            StoredSecret {
                value,
                category: category.clone(),
                updated_at_ms: now,
            },
        );
        self.persist(st)?;
        let count = st.secrets.len();
        drop(guard);

        if let Ok(mut c) = self.cached_count.write() {
            *c = count;
        }

        Ok(VaultSecretEntry {
            key,
            category,
            updated_at_ms: now,
            masked_preview: preview,
        })
    }

    pub fn get_secret(&self, key: &str) -> Result<Zeroizing<String>, VaultError> {
        let guard = self.state.read().map_err(|_| VaultError::Locked)?;
        let st = guard.as_ref().ok_or(VaultError::Locked)?;
        let item = st
            .secrets
            .get(key)
            .ok_or_else(|| VaultError::NotFound(key.to_string()))?;
        Ok(Zeroizing::new(item.value.clone()))
    }

    pub fn delete_secret(&self, key: &str) -> Result<bool, VaultError> {
        let mut guard = self.state.write().map_err(|_| VaultError::Locked)?;
        let st = guard.as_mut().ok_or(VaultError::Locked)?;
        let existed = st.secrets.remove(key).is_some();
        if existed {
            self.persist(st)?;
        }
        let count = st.secrets.len();
        drop(guard);

        if let Ok(mut c) = self.cached_count.write() {
            *c = count;
        }
        Ok(existed)
    }

    pub fn list_entries(&self) -> Result<Vec<VaultSecretEntry>, VaultError> {
        let guard = self.state.read().map_err(|_| VaultError::Locked)?;
        let st = guard.as_ref().ok_or(VaultError::Locked)?;
        Ok(st
            .secrets
            .iter()
            .map(|(k, v)| VaultSecretEntry {
                key: k.clone(),
                category: v.category.clone(),
                updated_at_ms: v.updated_at_ms,
                masked_preview: mask_secret(&v.value),
            })
            .collect())
    }

    /// Rotates the master passphrase with a fresh Argon2id salt and re-encrypts the vault.
    pub fn rekey(&self, new_passphrase: &str) -> Result<VaultStatus, VaultError> {
        if new_passphrase.len() < 6 {
            return Err(VaultError::Crypto(
                "new passphrase must be at least 6 characters".to_string(),
            ));
        }
        let mut guard = self.state.write().map_err(|_| VaultError::Locked)?;
        let st = guard.as_mut().ok_or(VaultError::Locked)?;
        let mut salt = [0u8; SALT_LEN];
        rand::thread_rng().fill_bytes(&mut salt);
        let key = Self::derive_key(new_passphrase, &salt)?;
        st.salt = salt;
        st.key = key;
        self.persist(st)?;
        drop(guard);
        Ok(self.status())
    }

    fn derive_key(passphrase: &str, salt: &[u8; SALT_LEN]) -> Result<Zeroizing<[u8; KEY_LEN]>, VaultError> {
        // Balanced Argon2id parameters (19 MiB, 2 iterations, 1 lane) per OWASP guidance.
        let params = Params::new(19 * 1024, 2, 1, Some(KEY_LEN))
            .map_err(|e| VaultError::Crypto(e.to_string()))?;
        let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
        let mut out = Zeroizing::new([0u8; KEY_LEN]);
        argon2
            .hash_password_into(passphrase.as_bytes(), salt, out.as_mut())
            .map_err(|e| VaultError::Crypto(e.to_string()))?;
        Ok(out)
    }

    fn persist(&self, st: &UnlockedState) -> Result<(), VaultError> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let plaintext = Zeroizing::new(serde_json::to_vec(&st.secrets)?);
        let mut nonce_bytes = [0u8; NONCE_LEN];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);

        let cipher = Aes256Gcm::new_from_slice(&*st.key)
            .map_err(|e| VaultError::Crypto(e.to_string()))?;
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_ref())
            .map_err(|e| VaultError::Crypto(e.to_string()))?;

        let env = VaultDiskEnvelope {
            version: 1,
            cipher: "AES-256-GCM".to_string(),
            kdf: "Argon2id".to_string(),
            salt_b64: B64.encode(st.salt),
            nonce_b64: B64.encode(nonce_bytes),
            ciphertext_b64: B64.encode(ciphertext),
            secret_count: st.secrets.len(),
        };

        let tmp = self.path.with_extension("tmp");
        let bytes = serde_json::to_vec_pretty(&env)?;
        fs::write(&tmp, &bytes)?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
        }

        fs::rename(tmp, &self.path)?;
        Ok(())
    }

    fn read_envelope(path: &Path) -> Result<VaultDiskEnvelope, VaultError> {
        let data = fs::read(path)?;
        Ok(serde_json::from_slice(&data)?)
    }
}

pub fn mask_secret(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    if chars.len() <= 4 {
        return "••••".to_string();
    }
    let tail: String = chars[chars.len() - 4..].iter().collect();
    format!("••••••••{}", tail)
}
