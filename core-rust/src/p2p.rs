use crate::types::PeerNode;
use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedSyncEnvelope {
    pub sender_peer_id: String,
    pub timestamp_ms: i64,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
    pub digest_hex: String,
}

/// Local-only LAN P2P Node Sync manager.
/// Supports deterministic peer IDs, AES-256-GCM encrypted sync envelopes,
/// mDNS `_kaelox._tcp.local` descriptors, and WireGuard LAN config templates.
pub struct P2pSyncManager {
    local_peer_id: String,
    enabled: RwLock<bool>,
    peers: RwLock<Vec<PeerNode>>,
    sync_log: RwLock<Vec<serde_json::Value>>,
    shared_key: [u8; 32],
}

impl P2pSyncManager {
    pub fn new(enabled: bool) -> Self {
        let host = std::env::var("HOSTNAME").unwrap_or_else(|_| "kaelox-local-node".to_string());
        let mut h = Sha256::new();
        h.update(host.as_bytes());
        h.update(b":kaelox-p2p-v1");
        let digest = hex::encode(h.finalize());
        let local_peer_id = format!("12D3KooW{}", &digest[..20]);

        let mut key_hash = Sha256::new();
        let secret_seed = std::env::var("KAELOX_P2P_PSK")
            .unwrap_or_else(|_| format!("kaelox-lan-only-{}", local_peer_id));
        key_hash.update(secret_seed.as_bytes());
        let mut shared_key = [0u8; 32];
        shared_key.copy_from_slice(&key_hash.finalize());

        Self {
            local_peer_id,
            enabled: RwLock::new(enabled),
            peers: RwLock::new(Vec::new()),
            sync_log: RwLock::new(Vec::new()),
            shared_key,
        }
    }

    pub fn local_peer_id(&self) -> &str {
        &self.local_peer_id
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.read().map(|v| *v).unwrap_or(false)
    }

    pub fn set_enabled(&self, val: bool) -> bool {
        if let Ok(mut guard) = self.enabled.write() {
            *guard = val;
        }
        val
    }

    pub fn list_peers(&self) -> Vec<PeerNode> {
        self.peers.read().map(|p| p.clone()).unwrap_or_default()
    }

    pub fn register_lan_peer(
        &self,
        display_name: String,
        address: String,
        transport: String,
    ) -> PeerNode {
        let mut h = Sha256::new();
        h.update(address.as_bytes());
        h.update(display_name.as_bytes());
        let peer_id = format!("12D3KooW{}", &hex::encode(h.finalize())[..20]);
        let node = PeerNode {
            peer_id,
            display_name,
            address,
            transport: if transport.is_empty() {
                "libp2p_mdns".to_string()
            } else {
                transport
            },
            encrypted: true,
            last_seen_ms: Utc::now().timestamp_millis(),
            sync_state: if self.is_enabled() {
                "ready_encrypted".to_string()
            } else {
                "paired_standby".to_string()
            },
        };
        if let Ok(mut list) = self.peers.write() {
            list.retain(|p| p.peer_id != node.peer_id);
            list.push(node.clone());
        }
        node
    }

    pub fn encrypt_envelope(&self, payload: &serde_json::Value) -> anyhow::Result<EncryptedSyncEnvelope> {
        let plaintext = serde_json::to_vec(payload)?;
        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let cipher = Aes256Gcm::new_from_slice(&self.shared_key)
            .map_err(|e| anyhow::anyhow!("cipher init: {e}"))?;
        let ciphertext = cipher
            .encrypt(Nonce::from_slice(&nonce_bytes), plaintext.as_ref())
            .map_err(|e| anyhow::anyhow!("encrypt failed: {e}"))?;
        let mut dh = Sha256::new();
        dh.update(&nonce_bytes);
        dh.update(&ciphertext);
        Ok(EncryptedSyncEnvelope {
            sender_peer_id: self.local_peer_id.clone(),
            timestamp_ms: Utc::now().timestamp_millis(),
            nonce_b64: B64.encode(nonce_bytes),
            ciphertext_b64: B64.encode(ciphertext),
            digest_hex: hex::encode(dh.finalize()),
        })
    }

    pub fn decrypt_and_record(
        &self,
        env: &EncryptedSyncEnvelope,
    ) -> anyhow::Result<serde_json::Value> {
        let nonce_bytes = B64.decode(&env.nonce_b64)?;
        let ciphertext = B64.decode(&env.ciphertext_b64)?;
        if nonce_bytes.len() != 12 {
            anyhow::bail!("invalid nonce length");
        }
        let mut dh = Sha256::new();
        dh.update(&nonce_bytes);
        dh.update(&ciphertext);
        let expected = hex::encode(dh.finalize());
        if expected != env.digest_hex {
            anyhow::bail!("envelope integrity digest mismatch");
        }
        let cipher = Aes256Gcm::new_from_slice(&self.shared_key)
            .map_err(|e| anyhow::anyhow!("cipher init: {e}"))?;
        let plaintext = cipher
            .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
            .map_err(|_| anyhow::anyhow!("failed to decrypt P2P sync envelope"))?;
        let val: serde_json::Value = serde_json::from_slice(&plaintext)?;
        if let Ok(mut log) = self.sync_log.write() {
            log.push(serde_json::json!({
                "from": env.sender_peer_id,
                "received_at_ms": Utc::now().timestamp_millis(),
                "digest": &env.digest_hex[..16],
            }));
            if log.len() > 50 {
                log.remove(0);
            }
        }
        Ok(val)
    }

    pub fn wireguard_template(&self) -> String {
        format!(
            "[Interface]\n# Local Kaelox Node {}\nPrivateKey = <GENERATE_WITH_WG_GENKEY>\nAddress = 10.77.0.1/24\nListenPort = 51820\n\n# Add LAN peer sections below (zero cloud relay)\n[Peer]\n# PublicKey = <PEER_WG_PUBKEY>\n# AllowedIPs = 10.77.0.2/32\n# Endpoint = 192.168.1.50:51820\n",
            self.local_peer_id
        )
    }

    pub fn status_json(&self) -> serde_json::Value {
        let sync_count = self.sync_log.read().map(|l| l.len()).unwrap_or(0);
        serde_json::json!({
            "local_peer_id": self.local_peer_id,
            "enabled": self.is_enabled(),
            "mdns_service": "_kaelox._tcp.local",
            "transports": ["libp2p_mdns", "wireguard_lan"],
            "encryption": "AES-256-GCM",
            "cloud_relay": false,
            "peer_count": self.list_peers().len(),
            "synced_envelopes": sync_count,
            "peers": self.list_peers(),
        })
    }
}
