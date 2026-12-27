use reqwest::Client;
use serde_json::Value;
use std::time::Duration;

/// Typed HTTP/JSON bridge from Rust core daemon to the Python ML/Swarm FastAPI service.
#[derive(Clone)]
pub struct AgentBridge {
    client: Client,
    base_url: String,
}

impl AgentBridge {
    pub fn new(base_url: impl Into<String>) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(60))
            .build()
            .unwrap_or_default();
        Self {
            client,
            base_url: base_url.into().trim_end_matches('/').to_string(),
        }
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub async fn health(&self) -> Result<Value, String> {
        let url = format!("{}/health", self.base_url);
        let resp = self
            .client
            .get(&url)
            .timeout(Duration::from_secs(2))
            .send()
            .await
            .map_err(|e| e.to_string())?;
        resp.json::<Value>().await.map_err(|e| e.to_string())
    }

    pub async fn get_json(&self, path: &str) -> Result<Value, String> {
        let url = format!("{}{}", self.base_url, path);
        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = resp.status();
        let body = resp.json::<Value>().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("agent service returned {status}: {body}"));
        }
        Ok(body)
    }

    pub async fn post_json(&self, path: &str, payload: &Value) -> Result<Value, String> {
        let url = format!("{}{}", self.base_url, path);
        let resp = self
            .client
            .post(&url)
            .json(payload)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = resp.status();
        let body = resp.json::<Value>().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("agent service returned {status}: {body}"));
        }
        Ok(body)
    }
}
