use crate::types::{NotificationItem, PermissionTier};
use chrono::Utc;
use std::sync::RwLock;
use uuid::Uuid;

/// Authorized local notification & messaging bridge.
/// Outgoing replies ALWAYS require explicit user confirmation before status changes to `approved_sent`.
pub struct NotificationBridge {
    items: RwLock<Vec<NotificationItem>>,
}

impl Default for NotificationBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl NotificationBridge {
    pub fn new() -> Self {
        let now = Utc::now().timestamp_millis();
        let seeded = vec![
            NotificationItem {
                id: Uuid::new_v4().to_string(),
                source_app: "Local System".to_string(),
                sender: "Kaelox Guard".to_string(),
                summary: "Local workspace indexed and ready for offline queries.".to_string(),
                raw_preview: "Vector index online. Zero cloud egress verified.".to_string(),
                drafted_reply: None,
                permission_tier: PermissionTier::Allowed,
                status: "pending_review".to_string(),
                received_at_ms: now - 45_000,
            },
            NotificationItem {
                id: Uuid::new_v4().to_string(),
                source_app: "Messaging Bridge".to_string(),
                sender: "Engineering Lead".to_string(),
                summary: "Asked for ETA on the Wasmtime sandbox benchmark report.".to_string(),
                raw_preview: "Hey, can you share the fuel-limit numbers once your local run completes?".to_string(),
                drafted_reply: Some("Fuel-limit benchmarks are running locally now; I'll share the verified report shortly.".to_string()),
                permission_tier: PermissionTier::ConfirmRequired,
                status: "pending_review".to_string(),
                received_at_ms: now - 12_000,
            },
        ];
        Self {
            items: RwLock::new(seeded),
        }
    }

    pub fn list(&self) -> Vec<NotificationItem> {
        self.items.read().map(|i| i.clone()).unwrap_or_default()
    }

    pub fn ingest(
        &self,
        source_app: String,
        sender: String,
        summary: String,
        raw_preview: String,
        drafted_reply: Option<String>,
    ) -> NotificationItem {
        let tier = if drafted_reply.is_some() {
            PermissionTier::ConfirmRequired
        } else {
            PermissionTier::Allowed
        };
        let item = NotificationItem {
            id: Uuid::new_v4().to_string(),
            source_app,
            sender,
            summary,
            raw_preview,
            drafted_reply,
            permission_tier: tier,
            status: "pending_review".to_string(),
            received_at_ms: Utc::now().timestamp_millis(),
        };
        if let Ok(mut list) = self.items.write() {
            list.insert(0, item.clone());
            list.truncate(50);
        }
        item
    }

    /// Transitions a notification draft only on explicit confirmation or dismissal.
    pub fn decide(&self, id: &str, approve: bool) -> Option<NotificationItem> {
        let mut list = self.items.write().ok()?;
        let item = list.iter_mut().find(|n| n.id == id)?;
        item.status = if approve {
            "approved_sent".to_string()
        } else {
            "dismissed".to_string()
        };
        Some(item.clone())
    }
}
