use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use mc_core::{ServerState, ServerStatusSnapshot};
use serde::{Deserialize, Serialize};
use std::{net::SocketAddr, sync::Arc};
use tokio::sync::RwLock;
use tower_http::services::{ServeDir, ServeFile};
mod fabric_exporter;

#[derive(Clone)]
struct AppState {
    status: Arc<RwLock<ServerStatusSnapshot>>,
    profile_roots: Arc<RwLock<std::collections::HashMap<String, std::path::PathBuf>>>,
    processes: Arc<std::sync::Mutex<std::collections::HashMap<std::path::PathBuf, mc_core::server_process::ServerProcess>>>,
    monitor: Arc<std::sync::Mutex<mc_core::telemetry::Monitor>>,
}

#[derive(Deserialize)]
struct TelemetryQuery { server_id: Option<String> }

async fn telemetry(State(state): State<AppState>, axum::extract::Query(query): axum::extract::Query<TelemetryQuery>) -> Json<mc_core::telemetry::Telemetry> {
    let root = match query.server_id {
        Some(id) => state.profile_roots.read().await.get(&id).cloned(),
        None => None,
    };
    let target = root.as_ref().and_then(|root| state.processes.lock().unwrap().get_mut(root).and_then(|p| p.metrics_target()));
    let metrics = if target.is_some() {
        tokio::task::spawn_blocking(move || root.map(|root| fabric_exporter::read_metrics(&root)).unwrap_or((None, None)))
            .await.unwrap_or((None, None))
    } else { (None, None) };
    let mut sample = state.monitor.lock().unwrap().sample(target);
    sample.set_game_metrics(metrics.0, metrics.1);
    Json(sample)
}

async fn start_server(State(state): State<AppState>, Path(id): Path<String>, Json(config): Json<mc_core::server_process::LaunchConfig>) -> Result<StatusCode, (StatusCode, String)> {
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "請先掃描伺服器配置".into()))?;
    let mut processes = state.processes.lock().unwrap();
    if let Some(process) = processes.get_mut(&root) {
        if process.snapshot(0).0 { return Err((StatusCode::CONFLICT, "伺服器已在執行".into())); }
    }
    let process = mc_core::server_process::ServerProcess::launch(&root, config)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    processes.insert(root, process);
    Ok(StatusCode::NO_CONTENT)
}

async fn process_status(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<serde_json::Value>, StatusCode> {
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or(StatusCode::NOT_FOUND)?;
    let mut processes = state.processes.lock().unwrap();
    let (running, lines) = processes.get_mut(&root).map(|p| p.snapshot(0)).unwrap_or((false, Vec::new()));
    Ok(Json(serde_json::json!({ "running": running, "lines": lines })))
}

async fn refresh_players(State(state): State<AppState>, Path(id): Path<String>) -> Result<Json<Vec<(String, String, bool, String, String)>>, (StatusCode, String)> {
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器".into()))?;
    let sequence = {
        let mut processes = state.processes.lock().unwrap();
        let process = processes.get_mut(&root).ok_or((StatusCode::BAD_REQUEST, "伺服器未執行".into()))?;
        process.request_player_list().map_err(|e| (StatusCode::BAD_REQUEST, e))?
    };
    for _ in 0..25 {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        let player_result = state.processes.lock().unwrap().get_mut(&root).and_then(|p| p.player_list_after(sequence));
        if let Some(players) = player_result {
            let operators = std::fs::read(root.join("ops.json")).ok()
                .and_then(|bytes| serde_json::from_slice::<Vec<serde_json::Value>>(&bytes).ok())
                .unwrap_or_default().into_iter().filter_map(|entry| entry.get("uuid").and_then(|uuid| uuid.as_str()).map(str::to_ascii_lowercase))
                .collect::<std::collections::HashSet<_>>();
            let mut detailed = Vec::with_capacity(players.len());
            for (uuid, name) in players {
                let is_op = operators.contains(&uuid);
                let mut location = None;
                for dimension in ["minecraft:overworld", "minecraft:the_nether", "minecraft:the_end"] {
                    let sequence = state.processes.lock().unwrap().get_mut(&root)
                        .and_then(|process| process.request_player_location(&name, dimension).ok());
                    let Some(sequence) = sequence else { continue };
                    for _ in 0..12 {
                        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        let result = state.processes.lock().unwrap().get_mut(&root)
                            .and_then(|process| process.location_result_after(sequence));
                        if let Some(result) = result {
                            if let Some(coords) = result { location = Some((dimension, coords)); }
                            break;
                        }
                    }
                    if location.is_some() { break; }
                }
                let (dimension, coords) = location.map(|(dimension, coords)| (dimension.to_string(), coords))
                    .unwrap_or_else(|| ("未知".into(), "未知".into()));
                detailed.push((uuid, name, is_op, dimension, coords));
            }
            return Ok(Json(detailed));
        }
    }
    Err((StatusCode::REQUEST_TIMEOUT, "未收到伺服器玩家清單".into()))
}

async fn stop_server(State(state): State<AppState>, Path(id): Path<String>) -> Result<StatusCode, (StatusCode, String)> {
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器".into()))?;
    let mut processes = state.processes.lock().unwrap();
    let process = processes.get_mut(&root).ok_or((StatusCode::BAD_REQUEST, "伺服器未執行".into()))?;
    process.request_stop().map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct ConsoleCommand { command: String }

async fn console_command(State(state): State<AppState>, Path(id): Path<String>, Json(body): Json<ConsoleCommand>) -> Result<StatusCode, (StatusCode, String)> {
    if body.command.trim().is_empty() || body.command.len() > 512 || body.command.contains(['\r', '\n']) {
        return Err((StatusCode::BAD_REQUEST, "指令無效".into()));
    }
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器".into()))?;
    let mut processes = state.processes.lock().unwrap();
    let process = processes.get_mut(&root).ok_or((StatusCode::BAD_REQUEST, "伺服器未執行".into()))?;
    process.send_command(body.command.trim()).map_err(|e| (StatusCode::BAD_REQUEST, e))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct SaveProperties { entries: Vec<(String, String)> }
async fn save_properties(State(state): State<AppState>, Path(id): Path<String>, Json(body): Json<SaveProperties>) -> Result<StatusCode, (StatusCode, String)> {
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器".into()))?;
    let path = root.join("server.properties").canonicalize().map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    if !path.starts_with(&root) { return Err((StatusCode::FORBIDDEN, "設定檔路徑無效".into())); }
    let mut values = std::collections::BTreeMap::new();
    for (key, value) in body.entries {
        if key.is_empty() || key.contains(['=', '\r', '\n']) || value.contains(['\r', '\n']) { return Err((StatusCode::BAD_REQUEST, "設定值無效".into())); }
        values.insert(key, value);
    }
    let original = tokio::fs::read_to_string(&path).await.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let mut output = String::new();
    for line in original.lines() {
        if let Some((key, _)) = line.split_once('=') {
            if let Some(value) = values.remove(key.trim()) { output.push_str(&format!("{}={}\r\n", key.trim(), value)); continue; }
        }
        output.push_str(line); output.push_str("\r\n");
    }
    for (key, value) in values { output.push_str(&format!("{key}={value}\r\n")); }
    let backup = root.join("備份檔案");
    tokio::fs::create_dir_all(&backup).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();
    tokio::fs::copy(&path, backup.join(format!("server.properties.{stamp}.bak"))).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    tokio::fs::write(path, output).await.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct CreateBackup { name: String }
async fn create_backup(State(state): State<AppState>, Path(id): Path<String>, Json(body): Json<CreateBackup>) -> Result<StatusCode, (StatusCode, String)> {
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器".into()))?;
    let restore_root = root.clone();
    let running = state.processes.lock().unwrap().get_mut(&root).is_some_and(|process| process.metrics_target().is_some());
    if running {
        let mut processes = state.processes.lock().unwrap();
        let process = processes.get_mut(&root).ok_or((StatusCode::BAD_REQUEST, "伺服器狀態已變更".into()))?;
        if let Err(error) = process.send_command("save-off").and_then(|_| process.send_command("save-all flush")) {
            let _ = process.send_command("save-on");
            return Err((StatusCode::BAD_REQUEST, error));
        }
    }
    if running { tokio::time::sleep(std::time::Duration::from_secs(2)).await; }
    let backup = tokio::task::spawn_blocking(move || mc_core::backup_files::create_zip_backup(&root, &body.name)).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    // Always resume world writes, including when archive creation fails.
    if running {
        if let Some(process) = state.processes.lock().unwrap().get_mut(&restore_root) { let _ = process.send_command("save-on"); }
    }
    backup.map_err(|e| (if e.kind() == std::io::ErrorKind::AlreadyExists { StatusCode::CONFLICT } else { StatusCode::BAD_REQUEST }, e.to_string()))?;
    Ok(StatusCode::CREATED)
}

async fn shutdown_servers(State(state): State<AppState>) -> Result<StatusCode, (StatusCode, String)> {
    let mut processes = state.processes.lock().unwrap();
    for process in processes.values_mut() { process.request_stop().map_err(|e| (StatusCode::BAD_REQUEST, e))?; }
    Ok(StatusCode::ACCEPTED)
}

async fn shutdown_status(State(state): State<AppState>) -> Json<serde_json::Value> {
    let mut processes = state.processes.lock().unwrap();
    let running = processes.values_mut().any(|process| process.snapshot(0).0);
    Json(serde_json::json!({ "running": running }))
}

#[derive(Serialize)]
struct HealthResponse {
    ok: bool,
    service: &'static str,
    local_only: bool,
}

#[derive(Deserialize)]
struct RenameBackup {
    old: String,
    new: String,
}

#[derive(Deserialize)]
struct ScanProfiles {
    root: String,
}

async fn server_catalog(headers: HeaderMap) -> Result<Json<mc_core::server_creator::ServerCatalog>, StatusCode> {
    if has_proxy_headers(&headers) { return Err(StatusCode::UNAUTHORIZED); }
    tokio::task::spawn_blocking(mc_core::server_creator::catalog).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(Json).map_err(|_| StatusCode::BAD_GATEWAY)
}

async fn create_server(State(state): State<AppState>, headers: HeaderMap, Json(body): Json<mc_core::server_creator::CreateServerRequest>) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    if has_proxy_headers(&headers) { return Err((StatusCode::UNAUTHORIZED, "需要本機連線".into())); }
    let parent = body.parent_dir.clone();
    let path = tokio::task::spawn_blocking(move || mc_core::server_creator::create(body)).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let profiles = tokio::task::spawn_blocking(move || mc_core::world_profiles::scan_profiles(std::path::Path::new(&parent))).await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let mut roots = state.profile_roots.write().await;
    *roots = profiles.iter().enumerate().map(|(index, profile)| (format!("profile-{index}"), profile.root.clone())).collect();
    let root = path.to_string_lossy().to_string();
    Ok(Json(serde_json::json!({"root": root, "created": true})))
}

#[derive(Deserialize)]
struct RenameProfile { new_name: String }

async fn rename_profile(State(state): State<AppState>, Path(id): Path<String>, headers: HeaderMap, Json(body): Json<RenameProfile>) -> Result<Json<serde_json::Value>, (StatusCode, String)> {
    if has_proxy_headers(&headers) { return Err((StatusCode::UNAUTHORIZED, "需要本機連線".into())); }
    let mut roots = state.profile_roots.write().await;
    let root = roots.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器".into()))?;
    let mut processes = state.processes.lock().unwrap();
    if processes.get_mut(&root).is_some_and(|process| process.snapshot(0).0) {
        return Err((StatusCode::CONFLICT, "請先完全停止伺服器再改名".into()));
    }
    let next_root = mc_core::world_profiles::rename_profile_directory(&root, body.new_name.trim())
        .map_err(|error| (if error.kind() == std::io::ErrorKind::AlreadyExists { StatusCode::CONFLICT } else { StatusCode::BAD_REQUEST }, error.to_string()))?;
    processes.remove(&root);
    roots.insert(id, next_root.clone());
    let display_root = next_root.to_string_lossy().replace(r"\\?\", "");
    Ok(Json(serde_json::json!({"root": display_root})))
}

async fn scan_profiles(State(state): State<AppState>, headers: HeaderMap, Json(body): Json<ScanProfiles>) -> Result<Json<serde_json::Value>, StatusCode> {
    if has_proxy_headers(&headers) { return Err(StatusCode::UNAUTHORIZED); }
    let profiles = tokio::task::spawn_blocking(move ||
        mc_core::world_profiles::scan_profiles(std::path::Path::new(&body.root))
    ).await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
      .map_err(|_| StatusCode::BAD_REQUEST)?;
    *state.profile_roots.write().await = profiles.iter().enumerate()
        .map(|(index, p)| (format!("profile-{index}"), p.root.clone())).collect();
    let result: Vec<_> = profiles.into_iter().map(|p| {
        let root = p.root.to_string_lossy();
        let display_root = root.strip_prefix(r"\\?\").unwrap_or(&root);
        serde_json::json!({
        "name": p.name, "root": display_root, "jar": p.jar, "launchArgs": p.launch_args, "javaPath": p.java_path,
        "properties": p.properties, "mods": p.mods, "datapacks": p.datapacks,
        "minRamGb": p.min_ram_gb, "maxRamGb": p.max_ram_gb, "jvmArgs": p.jvm_args
    })}).collect();
    Ok(Json(serde_json::json!(result)))
}

async fn backup_files(State(state): State<AppState>, Path(id): Path<String>, headers: HeaderMap) -> Result<Json<Vec<(String, u64)>>, StatusCode> {
    if has_proxy_headers(&headers) { return Err(StatusCode::UNAUTHORIZED); }
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or(StatusCode::NOT_FOUND)?;
    let result = tokio::task::spawn_blocking(move || mc_core::backup_files::list_backup_files(&root))
        .await.map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    match result {
        Ok(files) => Ok(Json(files)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Json(Vec::new())),
        Err(_) => Err(StatusCode::BAD_REQUEST),
    }
}

async fn rename_backup(State(state): State<AppState>, Path(id): Path<String>, headers: HeaderMap, Json(body): Json<RenameBackup>) -> Result<StatusCode, (StatusCode, &'static str)> {
    if has_proxy_headers(&headers) { return Err((StatusCode::UNAUTHORIZED, "需要登入")); }
    let root = state.profile_roots.read().await.get(&id).cloned().ok_or((StatusCode::NOT_FOUND, "找不到伺服器"))?;
    let result = tokio::task::spawn_blocking(move || mc_core::backup_files::rename_backup_file(&root, &body.old, &body.new))
        .await.map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "改名失敗"))?;
    result.map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => (StatusCode::CONFLICT, "同名備份已存在"),
        std::io::ErrorKind::NotFound => (StatusCode::NOT_FOUND, "找不到備份檔案"),
        _ => (StatusCode::BAD_REQUEST, "檔名或備份路徑無效"),
    })?;
    Ok(StatusCode::NO_CONTENT)
}

/// Detects reverse-proxy headers (e.g., Cloudflare Tunnel) so auth bypass is never
/// accidentally granted to external traffic arriving via 127.0.0.1.
fn has_proxy_headers(headers: &HeaderMap) -> bool {
    const PROXY_HEADERS: &[&str] = &[
        "cf-connecting-ip",
        "cf-ray",
        "x-forwarded-for",
        "x-real-ip",
    ];
    PROXY_HEADERS.iter().any(|h| headers.contains_key(*h))
}

async fn health(headers: HeaderMap) -> Json<HealthResponse> {
    let local_only = !has_proxy_headers(&headers);
    Json(HealthResponse {
        ok: true,
        service: "mc-server",
        local_only,
    })
}

async fn get_status(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ServerStatusSnapshot>, (StatusCode, &'static str)> {
    if has_proxy_headers(&headers) {
        return Err((
            StatusCode::UNAUTHORIZED,
            "偵測到反向代理標頭，請先完成遠端登入驗證",
        ));
    }
    let snapshot = state.status.read().await.clone();
    Ok(Json(snapshot))
}

#[tokio::main]
async fn main() {
    let state = AppState {
        processes: Default::default(),
        monitor: Default::default(),
        profile_roots: Arc::new(RwLock::new(std::collections::HashMap::new())),
        status: Arc::new(RwLock::new(ServerStatusSnapshot {
            server_id: "survival_01".to_string(),
            display_name: "主生存服 (Survival)".to_string(),
            state: ServerState::Stopped,
            maintenance_mode: false,
            cooldown_until_ms: None,
            countdown_until_ms: None,
            expected_exit: false,
        })),
    };

    let spa = ServeDir::new("frontend/dist")
        .not_found_service(ServeFile::new("frontend/dist/index.html"));

    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/status", get(get_status))
        .route("/api/world-profiles/scan", post(scan_profiles))
        .route("/api/server-catalog", get(server_catalog))
        .route("/api/servers/create", post(create_server))
        .route("/api/servers/{id}/rename", post(rename_profile))
        .route("/api/telemetry", get(telemetry))
        .route("/api/servers/{id}/start", post(start_server))
        .route("/api/servers/{id}/process", get(process_status))
        .route("/api/servers/{id}/players/refresh", post(refresh_players))
        .route("/api/servers/{id}/stop", post(stop_server))
        .route("/api/servers/{id}/console", post(console_command))
        .route("/api/servers/{id}/properties", post(save_properties))
        .route("/api/servers/{id}/backups/create", post(create_backup))
        .route("/api/shutdown", post(shutdown_servers))
        .route("/api/shutdown/status", get(shutdown_status))
        .route("/api/servers/{id}/backups", get(backup_files))
        .route("/api/servers/{id}/backups/rename", post(rename_backup))
        .fallback_service(spa)
        .with_state(state);

    let port = std::env::var("MC_DASHBOARD_PORT").ok().and_then(|v| v.parse::<u16>().ok()).unwrap_or(8080);
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    println!("mc-server listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind 127.0.0.1:8080");
    axum::serve(listener, app).await.expect("server error");
}
