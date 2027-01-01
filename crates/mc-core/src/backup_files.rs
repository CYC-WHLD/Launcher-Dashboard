use std::{fs, io, path::{Path, PathBuf}};
use zip::{write::SimpleFileOptions, ZipWriter};

fn backup_directory(server_root: &Path) -> io::Result<PathBuf> {
    let root = server_root.canonicalize()?;
    let directory = root.join("備份檔案").canonicalize()?;
    if !directory.starts_with(&root) {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "Invalid backup directory"));
    }
    Ok(directory)
}

fn valid_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".."
        && !name.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
        && !name.ends_with([' ', '.'])
}

fn extension(name: &str) -> Option<&'static str> {
    if name.to_ascii_lowercase().ends_with(".tar.gz") { Some(".tar.gz") }
    else if name.to_ascii_lowercase().ends_with(".zip") { Some(".zip") }
    else { None }
}

pub fn list_backup_files(server_root: &Path) -> io::Result<Vec<(String, u64)>> {
    fs::create_dir_all(server_root.join("備份檔案"))?;
    let directory = backup_directory(server_root)?;
    let mut files = Vec::new();
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if entry.file_type()?.is_file() && valid_name(&name) && extension(&name).is_some() {
            files.push((name, entry.metadata()?.len()));
        }
    }
    files.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(files)
}

pub fn rename_backup_file(server_root: &Path, old: &str, new: &str) -> io::Result<()> {
    if !valid_name(old) || !valid_name(new) || extension(old).is_none() || extension(old) != extension(new) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "檔名或副檔名無效"));
    }
    let directory = backup_directory(server_root)?;
    let source = directory.join(old);
    if !fs::symlink_metadata(&source)?.file_type().is_file() || !source.canonicalize()?.starts_with(&directory) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "備份檔案無效"));
    }
    if old == new { return Ok(()); }
    let destination = directory.join(new);
    if destination.try_exists()? {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists, "同名備份已存在"));
    }
    fs::rename(source, destination)
}

pub fn create_zip_backup(server_root: &Path, name: &str) -> io::Result<()> {
    if !valid_name(name) || extension(name) != Some(".zip") {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "備份檔名無效"));
    }
    let root = server_root.canonicalize()?;
    let output_dir = root.join("備份檔案");
    fs::create_dir_all(&output_dir)?;
    let output_dir = output_dir.canonicalize()?;
    if !output_dir.starts_with(&root) { return Err(io::Error::new(io::ErrorKind::PermissionDenied, "備份路徑無效")); }
    let properties = fs::read_to_string(root.join("server.properties"))?;
    let world_name = properties.lines().find_map(|line| {
        let line = line.trim();
        if line.starts_with('#') || line.starts_with('!') { return None; }
        let (key, value) = line.split_once('=')?;
        (key.trim() == "level-name").then(|| value.trim())
    }).filter(|value| !value.is_empty()).unwrap_or("world");
    let relative_world = Path::new(world_name);
    if relative_world.is_absolute() || relative_world.components().any(|component| !matches!(component, std::path::Component::Normal(_))) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "世界目錄名稱無效"));
    }
    let world_root = root.join(relative_world).canonicalize()?;
    if !world_root.starts_with(&root) || !world_root.is_dir() {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "世界目錄路徑無效"));
    }
    let destination = output_dir.join(name);
    if destination.exists() { return Err(io::Error::new(io::ErrorKind::AlreadyExists, "同名備份已存在")); }
    let file = fs::File::create(&destination)?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    fn add_dir(zip: &mut ZipWriter<fs::File>, root: &Path, directory: &Path, options: SimpleFileOptions) -> io::Result<()> {
        for item in fs::read_dir(directory)? {
            let item = item?;
            let kind = item.file_type()?;
            if kind.is_symlink() { continue; }
            let path = item.path();
            let relative = path.strip_prefix(root).map_err(|_| io::Error::new(io::ErrorKind::PermissionDenied, "備份路徑逸出"))?;
            let name = relative.to_string_lossy().replace('\\', "/");
            if kind.is_dir() { zip.add_directory(format!("{name}/"), options)?; add_dir(zip, root, &path, options)?; }
            else if kind.is_file() { zip.start_file(name, options)?; let mut input = fs::File::open(path)?; io::copy(&mut input, zip)?; }
        }
        Ok(())
    }
    if let Err(error) = add_dir(&mut zip, &root, &world_root, options).and_then(|_| zip.finish().map(|_| ()).map_err(io::Error::other)) {
        let _ = fs::remove_file(destination);
        return Err(error);
    }
    Ok(())
}
