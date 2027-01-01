use std::{env, fs, path::{Path, PathBuf}};

fn collect(directory: &Path, prefix: &str, files: &mut Vec<(String, PathBuf)>) {
    for entry in fs::read_dir(directory).expect("請先建置 frontend/dist") {
        let entry = entry.expect("無法讀取資源");
        let name = format!("{prefix}/{}", entry.file_name().to_string_lossy());
        if entry.file_type().expect("無法讀取資源類型").is_dir() {
            collect(&entry.path(), &name, files);
        } else {
            files.push((name, entry.path()));
        }
    }
}

fn main() {
    let manifest = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let resource = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("icon.res");
    println!("cargo:rerun-if-changed=icon.ico");
    println!("cargo:rerun-if-changed=icon.rc");
    let status = std::process::Command::new("llvm-rc")
        .current_dir(&manifest).arg("/fo").arg(&resource).arg("icon.rc")
        .status().expect("需要 llvm-rc 編譯 Windows 圖示");
    assert!(status.success(), "Windows 圖示編譯失敗");
    println!("cargo:rustc-link-arg={}", resource.display());
    let project = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).parent().unwrap().to_path_buf();
    let backend = project.join("target/release/mc-server.exe");
    let frontend = project.join("frontend/dist");
    println!("cargo:rerun-if-changed={}", backend.display());
    println!("cargo:rerun-if-changed={}", frontend.display());
    assert!(backend.is_file(), "請先執行 cargo build --release -p mc-server");
    let mut files = vec![("mc-server.exe".to_string(), backend)];
    collect(&frontend, "frontend/dist", &mut files);
    let mut source = String::from("static EMBEDDED_FILES: &[(&str, &[u8])] = &[\n");
    for (name, path) in files {
        source.push_str(&format!("({name:?}, include_bytes!({:?})),\n", path.to_string_lossy()));
    }
    source.push_str("];\n");
    fs::write(PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("embedded.rs"), source).unwrap();
}
