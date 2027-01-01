use base64::Engine;
use serde::Serialize;
use sha1::{Digest, Sha1};
use std::{fs, io, path::{Path, PathBuf}, process::Command};

#[derive(Clone, Serialize)]
pub struct VersionOption { pub game: String, pub loader: String }

#[derive(Serialize)]
pub struct ServerCatalog {
    pub vanilla: Vec<VersionOption>,
    pub fabric: Vec<VersionOption>,
    pub forge: Vec<VersionOption>,
    pub neoforge: Vec<VersionOption>,
    pub quilt: Vec<VersionOption>,
}

fn numeric_version_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let left = a.split(|c: char| !c.is_ascii_digit()).filter_map(|part| part.parse::<u64>().ok());
    let right = b.split(|c: char| !c.is_ascii_digit()).filter_map(|part| part.parse::<u64>().ok());
    left.cmp(right)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateServerRequest {
    pub parent_dir: String,
    pub directory_name: String,
    pub loader: String,
    pub game_version: String,
    pub loader_version: Option<String>,
    pub eula_accepted: bool,
    pub java_path: Option<String>,
    pub min_ram_gb: u32,
    pub max_ram_gb: u32,
    pub whitelist_enabled: bool,
    pub whitelist_players: Vec<String>,
    pub icon_png_base64: Option<String>,
}

fn invalid(message: impl Into<String>) -> io::Error { io::Error::new(io::ErrorKind::InvalidInput, message.into()) }

fn fetch_text(url: &str) -> io::Result<String> {
    let mut command = Command::new("curl.exe");
    command.args(["--fail", "--location", "--silent", "--show-error", "--max-time", "60", "--user-agent", "Launcher-Dashboard/1.0", url]);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let output = command.output()?;
    if !output.status.success() { return Err(io::Error::other(format!("讀取版本資訊失敗（{url}）：{}", String::from_utf8_lossy(&output.stderr).trim()))); }
    String::from_utf8(output.stdout).map_err(io::Error::other)
}

fn download(url: &str, target: &Path) -> io::Result<()> {
    let mut command = Command::new("curl.exe");
    command.args(["--fail", "--location", "--silent", "--show-error", "--retry", "3", "--max-time", "1800", "--user-agent", "Launcher-Dashboard/1.0", "--output"])
        .arg(target).arg(url);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let output = command.output()?;
    if !output.status.success() {
        let _ = fs::remove_file(target);
        return Err(io::Error::other(format!("下載失敗（{url}）：{}", String::from_utf8_lossy(&output.stderr).trim())));
    }
    let metadata = fs::metadata(target)?;
    if !metadata.is_file() || metadata.len() < 1024 { let _ = fs::remove_file(target); return Err(io::Error::new(io::ErrorKind::InvalidData, "下載檔案不完整")); }
    Ok(())
}

fn versions_from_array(text: &str, key: &str) -> io::Result<Vec<String>> {
    serde_json::from_str::<serde_json::Value>(text).map_err(io::Error::other)?.as_array()
        .map(|items| items.iter().filter(|item| item.get("stable").and_then(|v| v.as_bool()).unwrap_or(true))
            .filter_map(|item| item.get(key).and_then(|v| v.as_str()).map(str::to_owned)).collect())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "版本資料格式無效"))
}

fn latest_compatible_loader(url: &str) -> io::Result<String> {
    let value: serde_json::Value = serde_json::from_str(&fetch_text(url)?).map_err(io::Error::other)?;
    value.as_array().and_then(|versions| versions.iter().find(|entry| {
        entry.get("loader").and_then(|loader| loader.get("stable")).and_then(|stable| stable.as_bool()).unwrap_or(true)
    })).and_then(|entry| entry.get("loader").and_then(|loader| loader.get("version")).and_then(|version| version.as_str()))
        .map(str::to_owned).ok_or_else(|| invalid("找不到該 Minecraft 版本相容的 Loader"))
}

fn latest_stable_version(url: &str) -> io::Result<String> {
    versions_from_array(&fetch_text(url)?, "version")?.into_iter().next()
        .ok_or_else(|| invalid("找不到可用的穩定版本"))
}

pub fn catalog() -> io::Result<ServerCatalog> {
    let manifest: serde_json::Value = serde_json::from_str(&fetch_text("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")?).map_err(io::Error::other)?;
    let vanilla = manifest["versions"].as_array().ok_or_else(|| invalid("Minecraft 版本清單無效"))?.iter()
        .filter(|item| item["type"] == "release").filter_map(|item| item["id"].as_str())
        .map(|game| VersionOption { game: game.to_owned(), loader: String::new() }).collect();
    let fabric_games = versions_from_array(&fetch_text("https://meta.fabricmc.net/v2/versions/game")?, "version")?;
    let fabric = fabric_games.into_iter().map(|game| VersionOption { game, loader: String::new() }).collect();
    let quilt_games = versions_from_array(&fetch_text("https://meta.quiltmc.org/v3/versions/game")?, "version")?;
    let quilt = quilt_games.into_iter().map(|game| VersionOption { game, loader: String::new() }).collect();
    let promotions: serde_json::Value = serde_json::from_str(&fetch_text("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")?).map_err(io::Error::other)?;
    let mut forge_options = std::collections::BTreeMap::<String, String>::new();
    if let Some(entries) = promotions["promos"].as_object() {
        for (key, value) in entries {
            let Some(game) = key.strip_suffix("-recommended").or_else(|| key.strip_suffix("-latest")) else { continue };
            if let Some(loader) = value.as_str() {
                let slot = forge_options.entry(game.to_owned()).or_default();
                if key.ends_with("-recommended") || slot.is_empty() { *slot = loader.to_owned(); }
            }
        }
    }
    let mut forge: Vec<_> = forge_options.into_iter().map(|(game, loader)| VersionOption { game, loader }).collect();
    forge.sort_by(|a, b| numeric_version_cmp(&b.game, &a.game));
    let xml = fetch_text("https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml")?;
    let mut neo = Vec::new();
    for value in xml.split("<version>").skip(1).filter_map(|part| part.split_once("</version>").map(|x| x.0)) {
        let mut parts = value.split('.');
        let Some(major) = parts.next().and_then(|v| v.parse::<u32>().ok()) else { continue };
        let Some(minor) = parts.next().and_then(|v| v.parse::<u32>().ok()) else { continue };
        if major >= 20 {
            let game = if major >= 26 { format!("{major}.{minor}") } else { format!("1.{major}.{minor}") };
            neo.push(VersionOption { game, loader: value.to_owned() });
        }
    }
    neo.sort_by(|a, b| numeric_version_cmp(&b.game, &a.game).then_with(|| numeric_version_cmp(&b.loader, &a.loader)));
    neo.dedup_by(|a, b| a.game == b.game);
    Ok(ServerCatalog { vanilla, fabric, forge, neoforge: neo, quilt })
}

pub fn valid_directory_name(name: &str) -> bool {
    let reserved_base = name.to_ascii_uppercase();
    let reserved_base = reserved_base.split('.').next().unwrap_or_default();
    let reserved = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"];
    !name.trim().is_empty() && name.len() <= 120 && name != "." && name != ".." && !name.ends_with([' ', '.'])
        && !name.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
        && !name.contains(['/', '\\']) && !reserved.contains(&reserved_base)
}

fn valid_version(value: &str) -> bool {
    !value.is_empty() && value.len() <= 64 && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || b".-_+".contains(&byte))
}

fn run_java(java: &str, dir: &Path, args: &[String]) -> io::Result<()> {
    let mut command = Command::new(if java.trim().is_empty() { "java" } else { java });
    command.current_dir(dir).args(args);
    #[cfg(windows)] { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
    let status = command.status()?;
    if status.success() { Ok(()) } else { Err(io::Error::other(format!("安裝器結束代碼：{status}"))) }
}

fn find_file(root: &Path, wanted: &str) -> Option<PathBuf> {
    fn walk(dir: &Path, wanted: &str, depth: usize) -> Option<PathBuf> {
        if depth > 12 { return None; }
        for item in fs::read_dir(dir).ok()? {
            let item = item.ok()?;
            let ty = item.file_type().ok()?;
            if ty.is_symlink() { continue; }
            if ty.is_file() && item.file_name() == wanted { return Some(item.path()); }
            if ty.is_dir() { if let Some(found) = walk(&item.path(), wanted, depth + 1) { return Some(found); } }
        }
        None
    }
    walk(root, wanted, 0)
}

fn merge_installer_output(source: &Path, target: &Path) -> io::Result<()> {
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_symlink() { continue; }
        let destination = target.join(entry.file_name());
        if kind.is_dir() {
            fs::create_dir_all(&destination)?;
            merge_installer_output(&entry.path(), &destination)?;
            fs::remove_dir(entry.path())?;
        } else if kind.is_file() {
            if destination.exists() { fs::remove_file(entry.path())?; }
            else { fs::rename(entry.path(), destination)?; }
        }
    }
    Ok(())
}

pub fn create(request: CreateServerRequest) -> io::Result<PathBuf> {
    if !request.eula_accepted { return Err(invalid("建立伺服器前必須確認 Minecraft EULA")); }
    if !valid_directory_name(&request.directory_name) { return Err(invalid("伺服器資料夾名稱無效")); }
    if !valid_version(&request.game_version) { return Err(invalid("Minecraft 版本無效")); }
    if request.loader_version.as_deref().is_some_and(|value| !valid_version(value)) { return Err(invalid("核心版本無效")); }
    if request.min_ram_gb == 0 || request.max_ram_gb < request.min_ram_gb || request.max_ram_gb > 512 {
        return Err(invalid("初始記憶體設定無效，最大值須大於等於最小值且不超過 512 GB"));
    }
    if request.whitelist_enabled && request.whitelist_players.iter().all(|line| line.trim().is_empty()) {
        return Err(invalid("白名單已開啟，請至少輸入一位玩家的名稱或 UUID"));
    }
    let parent = Path::new(&request.parent_dir).canonicalize()?;
    if !parent.is_dir() { return Err(invalid("父資料夾無效")); }
    let destination = parent.join(&request.directory_name);
    if destination.exists() { return Err(io::Error::new(io::ErrorKind::AlreadyExists, "目標資料夾已存在")); }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let staging = parent.join(format!(".class08-install-{}-{stamp}", std::process::id()));
    fs::create_dir(&staging)?;
    let result = (|| {
        let java = request.java_path.as_deref().unwrap_or("");
        let launch_jar: String;
        match request.loader.as_str() {
            "vanilla" => {
                let manifest: serde_json::Value = serde_json::from_str(&fetch_text("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")?).map_err(io::Error::other)?;
                let entry = manifest["versions"].as_array().and_then(|all| all.iter().find(|v| v["id"] == request.game_version)).ok_or_else(|| invalid("找不到所選 Minecraft 版本"))?;
                let meta: serde_json::Value = serde_json::from_str(&fetch_text(entry["url"].as_str().ok_or_else(|| invalid("版本資料缺少 URL"))?)?).map_err(io::Error::other)?;
                let server = &meta["downloads"]["server"];
                let url = server["url"].as_str().ok_or_else(|| invalid("此版本沒有官方伺服器檔案"))?;
                let target = staging.join("server.jar"); download(url, &target)?;
                if let Some(expected) = server["sha1"].as_str() {
                    let actual = format!("{:x}", Sha1::digest(fs::read(&target)?));
                    if actual != expected { return Err(io::Error::new(io::ErrorKind::InvalidData, "官方伺服器檔案 SHA-1 驗證失敗")); }
                }
                launch_jar = "server.jar".into();
            }
            "fabric" => {
                let loader = latest_compatible_loader(&format!("https://meta.fabricmc.net/v2/versions/loader/{}", request.game_version))?;
                let installer = latest_stable_version("https://meta.fabricmc.net/v2/versions/installer")?;
                let url = format!("https://meta.fabricmc.net/v2/versions/loader/{}/{}/{}/server/jar", request.game_version, loader, installer);
                download(&url, &staging.join("fabric-server-launch.jar"))?;
                launch_jar = "fabric-server-launch.jar".into();
            }
            "forge" | "neoforge" => {
                let loader = request.loader_version.as_deref().ok_or_else(|| invalid("缺少模組核心版本"))?;
                let (base, coordinate, installer_name) = if request.loader == "forge" {
                    ("https://maven.minecraftforge.net/net/minecraftforge/forge/", format!("{}-{loader}", request.game_version), format!("forge-{}-{loader}-installer.jar", request.game_version))
                } else {
                    ("https://maven.neoforged.net/releases/net/neoforged/neoforge/", loader.to_owned(), format!("neoforge-{loader}-installer.jar"))
                };
                let url = format!("{base}{coordinate}/{installer_name}");
                let installer = staging.join(&installer_name); download(&url, &installer)?;
                run_java(java, &staging, &["-jar".into(), installer_name, "--installServer".into()])?;
                fs::remove_file(&installer)?;
                let args_file = find_file(&staging, "win_args.txt").ok_or_else(|| invalid("安裝器未產生伺服器啟動參數"))?;
                let relative = args_file.strip_prefix(&staging).map_err(io::Error::other)?.to_string_lossy().replace('\\', "/");
                fs::write(staging.join("run.bat"), format!("@echo off\r\njava @user_jvm_args.txt @{relative} %*\r\n"))?;
                fs::write(staging.join("user_jvm_args.txt"), "# JVM arguments are managed by Launcher Dashboard.\r\n")?;
                launch_jar = "run.bat".into();
            }
            "quilt" => {
                let loader = latest_compatible_loader(&format!("https://meta.quiltmc.org/v3/versions/loader/{}", request.game_version))?;
                let installer_name = "quilt-installer.jar";
                download("https://quiltmc.org/api/v1/download-latest-installer/java-universal", &staging.join(installer_name))?;
                run_java(java, &staging, &["-jar".into(), installer_name.into(), "install".into(), "server".into(), request.game_version.clone(), loader.clone(), "--download-server".into(), format!("--install-dir={}", staging.display())])?;
                let launcher = find_file(&staging, "quilt-server-launch.jar").ok_or_else(|| invalid("Quilt 安裝器未產生伺服器啟動 JAR"))?;
                if launcher.parent() != Some(staging.as_path()) {
                    let install_output = launcher.parent().ok_or_else(|| invalid("Quilt 安裝目錄無效"))?.to_path_buf();
                    merge_installer_output(&install_output, &staging)?;
                    fs::remove_dir(install_output)?;
                }
                launch_jar = "quilt-server-launch.jar".into();
                fs::remove_file(staging.join(installer_name))?;
            }
            _ => return Err(invalid("不支援的伺服器核心")),
        }
        fs::create_dir_all(staging.join("mods"))?;
        fs::write(staging.join("eula.txt"), "# By changing the setting below to TRUE you are indicating your agreement to the Minecraft EULA (https://aka.ms/MinecraftEULA).\r\neula=true\r\n")?;
        let properties = staging.join("server.properties");
        if !properties.exists() { fs::write(&properties, "#Minecraft server properties\r\nlevel-name=world\r\nserver-port=25565\r\nmotd=A Minecraft Server\r\n")?; }
        let property_text = fs::read_to_string(&properties)?;
        let mut has_whitelist = false;
        let mut normalized_properties = String::new();
        for line in property_text.lines() {
            if line.split_once('=').is_some_and(|(key, _)| key.trim() == "white-list") {
                if !has_whitelist { normalized_properties.push_str(&format!("white-list={}\r\n", request.whitelist_enabled)); }
                has_whitelist = true;
            } else { normalized_properties.push_str(line); normalized_properties.push_str("\r\n"); }
        }
        if !has_whitelist { normalized_properties.push_str(&format!("white-list={}\r\n", request.whitelist_enabled)); }
        fs::write(&properties, normalized_properties)?;
        if request.whitelist_enabled {
            let mut entries = Vec::new();
            for line in &request.whitelist_players {
                let line = line.trim();
                if line.is_empty() { continue; }
                entries.push(resolve_whitelist_entry(line)?);
            }
            entries.sort_by(|a, b| a["uuid"].as_str().cmp(&b["uuid"].as_str()));
            entries.dedup_by(|a, b| a["uuid"] == b["uuid"]);
            fs::write(staging.join("whitelist.json"), serde_json::to_vec_pretty(&entries).map_err(io::Error::other)?)?;
        }
        if let Some(encoded) = request.icon_png_base64.as_deref() {
            if encoded.len() > 1_000_000 { return Err(invalid("伺服器圖示檔案過大")); }
            let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_| invalid("伺服器圖示資料無效"))?;
            if bytes.len() < 24 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" {
                return Err(invalid("伺服器圖示必須是 PNG"));
            }
            let width = u32::from_be_bytes(bytes[16..20].try_into().map_err(io::Error::other)?);
            let height = u32::from_be_bytes(bytes[20..24].try_into().map_err(io::Error::other)?);
            if width != 64 || height != 64 { return Err(invalid("伺服器圖示必須為 64×64 像素")); }
            fs::write(staging.join("server-icon.png"), bytes)?;
        }
        fs::write(staging.join(".class08-launch.json"), serde_json::json!({
            "serverJar": launch_jar, "gameVersion": request.game_version, "loader": request.loader,
            "loaderVersion": request.loader_version, "javaPath": request.java_path.unwrap_or_default(),
            "minRamGb": request.min_ram_gb, "maxRamGb": request.max_ram_gb, "jvmArgs": ""
        }).to_string())?;
        Ok(())
    })();
    if let Err(error) = result { let _ = fs::remove_dir_all(&staging); return Err(error); }
    fs::rename(&staging, &destination)?;
    Ok(destination)
}

fn normalize_uuid(value: &str) -> Option<String> {
    let compact = value.replace('-', "").to_ascii_lowercase();
    if compact.len() != 32 || !compact.bytes().all(|byte| byte.is_ascii_hexdigit()) { return None; }
    Some(format!("{}-{}-{}-{}-{}", &compact[0..8], &compact[8..12], &compact[12..16], &compact[16..20], &compact[20..32]))
}

fn resolve_whitelist_entry(line: &str) -> io::Result<serde_json::Value> {
    let parts = line.split(|ch| ch == ',' || ch == '\t').map(str::trim).filter(|part| !part.is_empty()).collect::<Vec<_>>();
    if parts.len() > 2 { return Err(invalid("白名單每行請輸入玩家名稱、UUID，或以逗號分隔的名稱與 UUID")); }
    let name_part = parts.iter().copied().find(|part| normalize_uuid(part).is_none());
    let uuid_part = parts.iter().copied().find(|part| normalize_uuid(part).is_some());
    if let (Some(name), Some(uuid)) = (name_part, uuid_part) {
        if name.len() > 16 || !name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_') {
            return Err(invalid(format!("玩家名稱無效：{name}")));
        }
        return Ok(serde_json::json!({"uuid": normalize_uuid(uuid).unwrap(), "name": name}));
    }
    if let Some(name) = name_part {
        if name.len() > 16 || !name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_') {
            return Err(invalid(format!("玩家名稱無效：{name}")));
        }
        let profile: serde_json::Value = serde_json::from_str(&fetch_text(&format!("https://api.mojang.com/users/profiles/minecraft/{name}"))?).map_err(io::Error::other)?;
        let uuid = profile.get("id").and_then(|v| v.as_str()).and_then(normalize_uuid).ok_or_else(|| invalid(format!("找不到玩家名稱：{name}")))?;
        let resolved_name = profile.get("name").and_then(|v| v.as_str()).unwrap_or(name);
        return Ok(serde_json::json!({"uuid": uuid, "name": resolved_name}));
    }
    let uuid = normalize_uuid(uuid_part.ok_or_else(|| invalid("白名單玩家資料無效"))?).ok_or_else(|| invalid("UUID 格式無效"))?;
    let compact = uuid.replace('-', "");
    let profile: serde_json::Value = serde_json::from_str(&fetch_text(&format!("https://sessionserver.mojang.com/session/minecraft/profile/{compact}"))?).map_err(io::Error::other)?;
    let name = profile.get("name").and_then(|v| v.as_str()).ok_or_else(|| invalid(format!("找不到 UUID：{uuid}")))?;
    Ok(serde_json::json!({"uuid": uuid, "name": name}))
}

