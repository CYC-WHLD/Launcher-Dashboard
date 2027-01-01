use std::{fs, io, path::{Path, PathBuf}};

pub struct WorldProfile {
    pub name: String,
    pub root: PathBuf,
    pub jar: String,
    pub launch_args: Vec<String>,
    pub java_path: Option<String>,
    pub properties: Vec<(String, String)>,
    pub mods: Vec<String>,
    pub datapacks: Vec<String>,
    pub min_ram_gb: Option<u32>,
    pub max_ram_gb: Option<u32>,
    pub jvm_args: String,
}

/// Rename a scanned server directory by one safe child name.
pub fn rename_profile_directory(root: &Path, next_name: &str) -> io::Result<PathBuf> {
    if !crate::server_creator::valid_directory_name(next_name) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "伺服器資料夾名稱無效"));
    }
    let root = fs::canonicalize(root)?;
    if !root.is_dir() || !root.join("server.properties").is_file() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "找不到伺服器配置資料夾"));
    }
    let parent = root.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "伺服器資料夾無效"))?;
    let destination = parent.join(next_name);
    if destination.exists() { return Err(io::Error::new(io::ErrorKind::AlreadyExists, "同名伺服器資料夾已存在")); }
    fs::rename(&root, &destination)?;
    fs::canonicalize(destination)
}

/// Discover server configurations one directory below the selected parent.
pub fn scan_profiles(parent: &Path) -> io::Result<Vec<WorldProfile>> {
    let parent = fs::canonicalize(parent)?;
    let mut profiles = Vec::new();
    for entry in fs::read_dir(&parent)? {
        let entry = entry?;
        if !entry.file_type()?.is_dir() { continue; }
        let root = fs::canonicalize(entry.path())?;
        if root.parent() != Some(parent.as_path()) || !root.join("server.properties").is_file() { continue; }
        let properties_path = fs::canonicalize(root.join("server.properties"))?;
        if !properties_path.starts_with(&root) { continue; }
        let properties = fs::read_to_string(properties_path).unwrap_or_default()
            .lines().filter_map(|line| {
                let line = line.trim();
                if line.starts_with('#') || line.starts_with('!') { return None; }
                let (key, value) = line.split_once('=')?;
                Some((key.trim().to_string(), value.trim().to_string()))
            }).collect::<Vec<_>>();
        let world = properties.iter().find(|(key, _)| key == "level-name")
            .map(|(_, value)| value.as_str()).unwrap_or("world");
        let world_path = root.join(world);
        let packs = fs::canonicalize(&world_path).ok()
            .filter(|p| p.starts_with(&root)).map(|p| p.join("datapacks"));
        let list = |dir: &Path| -> Vec<String> {
            let Ok(resolved) = fs::canonicalize(dir) else { return Vec::new() };
            if !resolved.starts_with(&root) { return Vec::new(); }
            fs::read_dir(resolved).into_iter().flatten().filter_map(|e| e.ok())
                .filter(|e| e.file_type().map(|t| !t.is_symlink()).unwrap_or(false))
                .map(|e| e.file_name().to_string_lossy().into_owned()).collect()
        };
        let mut mods = list(&root.join("mods"));
        mods.retain(|name| name.ends_with(".jar") || name.ends_with(".jar.disabled"));
        let root_files = list(&root);
        let jar = if let Some(preferred) = ["server.jar", "fabric-server-launch.jar", "quilt-server-launch.jar", "run.bat"].into_iter()
            .find(|preferred| root_files.iter().any(|name| name == preferred)) {
            preferred.to_owned()
        } else { root_files.iter().find(|name| name.ends_with(".jar")).cloned().unwrap_or_default() };
        let launch_args = if jar == "run.bat" {
            let args_file = find_win_args(&root, 0);
            args_file.and_then(|path| path.strip_prefix(&root).ok().map(|relative| vec!["@user_jvm_args.txt".to_string(), format!("@{}", relative.to_string_lossy().replace('\\', "/")), "nogui".to_string()])).unwrap_or_default()
        } else { Vec::new() };
        let launcher_meta = fs::read(root.join(".class08-launch.json")).ok()
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok());
        let java_path = launcher_meta.as_ref()
            .and_then(|value| value.get("javaPath").and_then(|path| path.as_str()).map(str::to_owned))
            .filter(|value| !value.is_empty());
        let min_ram_gb = launcher_meta.as_ref().and_then(|value| value.get("minRamGb").and_then(|ram| ram.as_u64())).filter(|ram| *ram > 0).map(|ram| ram as u32);
        let max_ram_gb = launcher_meta.as_ref().and_then(|value| value.get("maxRamGb").and_then(|ram| ram.as_u64())).filter(|ram| *ram > 0).map(|ram| ram as u32);
        let jvm_args = launcher_meta.as_ref().and_then(|value| value.get("jvmArgs").and_then(|args| args.as_str()).map(str::to_owned)).unwrap_or_default();
        let mut datapacks = packs.map(|p| list(&p)).unwrap_or_default();
        mods.sort(); datapacks.sort();
        profiles.push(WorldProfile {
            name: entry.file_name().to_string_lossy().into_owned(), root, jar, launch_args, java_path,
            properties, mods, datapacks, min_ram_gb, max_ram_gb, jvm_args,
        });
    }
    profiles.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(profiles)
}

fn find_win_args(directory: &Path, depth: usize) -> Option<PathBuf> {
    if depth > 12 { return None; }
    for entry in fs::read_dir(directory).ok()? {
        let entry = entry.ok()?;
        let kind = entry.file_type().ok()?;
        if kind.is_symlink() { continue; }
        if kind.is_file() && entry.file_name() == "win_args.txt" { return Some(entry.path()); }
        if kind.is_dir() { if let Some(path) = find_win_args(&entry.path(), depth + 1) { return Some(path); } }
    }
    None
}
