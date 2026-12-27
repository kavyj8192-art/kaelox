use crate::types::{EventSeverity, KaeloxEvent};
use std::collections::VecDeque;
use std::sync::{Arc, RwLock};
use tokio::sync::broadcast;

const DEFAULT_CHANNEL_CAPACITY: usize = 512;
const DEFAULT_HISTORY_LIMIT: usize = 200;

/// Zero-copy async pub/sub EventBus backed by `tokio::sync::broadcast<Arc<KaeloxEvent>>`.
/// Adapted from OpenJarvis's EventBus spine for Kaelox's Rust core daemon.
#[derive(Clone)]
pub struct EventBus {
    sender: broadcast::Sender<Arc<KaeloxEvent>>,
    history: Arc<RwLock<VecDeque<Arc<KaeloxEvent>>>>,
    history_limit: usize,
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new(DEFAULT_CHANNEL_CAPACITY, DEFAULT_HISTORY_LIMIT)
    }
}

impl EventBus {
    pub fn new(capacity: usize, history_limit: usize) -> Self {
        let (sender, _) = broadcast::channel(capacity);
        Self {
            sender,
            history: Arc::new(RwLock::new(VecDeque::with_capacity(history_limit))),
            history_limit,
        }
    }

    pub fn publish(&self, event: KaeloxEvent) -> Arc<KaeloxEvent> {
        let arc_event = Arc::new(event);
        if let Ok(mut hist) = self.history.write() {
            if hist.len() >= self.history_limit {
                hist.pop_front();
            }
            hist.push_back(Arc::clone(&arc_event));
        }
        // Ignore SendError when no active WebSocket/internal subscribers exist.
        let _ = self.sender.send(Arc::clone(&arc_event));
        arc_event
    }

    pub fn emit(
        &self,
        topic: impl Into<String>,
        source: impl Into<String>,
        severity: EventSeverity,
        payload: serde_json::Value,
    ) -> Arc<KaeloxEvent> {
        self.publish(KaeloxEvent::new(topic, source, severity, payload))
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Arc<KaeloxEvent>> {
        self.sender.subscribe()
    }

    pub fn recent(&self, limit: usize) -> Vec<KaeloxEvent> {
        let Ok(hist) = self.history.read() else {
            return Vec::new();
        };
        hist.iter()
            .rev()
            .take(limit)
            .rev()
            .map(|e| (**e).clone())
            .collect()
    }

    pub fn subscriber_count(&self) -> usize {
        self.sender.receiver_count()
    }
}
