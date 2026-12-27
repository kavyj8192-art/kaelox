use serde_json::Value;

#[tauri::command]
async fn get_core_health() -> Result<Value, String> {
    let resp = reqwest::get("http://127.0.0.1:7420/health")
        .await
        .map_err(|e| e.to_string())?;
    resp.json::<Value>().await.map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_core_health])
        .run(tauri::generate_context!())
        .expect("error while running Kaelox Tauri v2 cockpit");
}
