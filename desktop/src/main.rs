#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use std::{fs, io::{Read, Write}, net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream}, path::PathBuf, process::{Child, Command}, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use tao::{event::{Event, WindowEvent}, event_loop::{ControlFlow, EventLoop}, window::WindowBuilder};
use wry::{WebContext, WebViewBuilder};

include!(concat!(env!("OUT_DIR"), "/embedded.rs"));

struct RuntimeFiles { root: PathBuf, files: Vec<PathBuf>, directories: Vec<PathBuf> }
impl RuntimeFiles {
    fn extract() -> std::io::Result<Self> {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let root = std::env::temp_dir().join(format!("LauncherDashboard-{}-{stamp}", std::process::id()));
        fs::create_dir(&root)?;
        let mut runtime = Self { root, files: Vec::new(), directories: Vec::new() };
        for (name, bytes) in EMBEDDED_FILES {
            let path = runtime.root.join(name);
            if let Some(parent) = path.parent() {
                if parent != runtime.root && !parent.exists() {
                    fs::create_dir_all(parent)?;
                    let mut current = parent;
                    while current != runtime.root {
                        runtime.directories.push(current.to_path_buf());
                        current = current.parent().unwrap();
                    }
                }
            }
            fs::write(&path, bytes)?;
            runtime.files.push(path);
        }
        Ok(runtime)
    }
}
impl Drop for RuntimeFiles {
    fn drop(&mut self) {
        for file in &self.files { let _ = fs::remove_file(file); }
        self.directories.sort_by_key(|path| std::cmp::Reverse(path.components().count()));
        self.directories.dedup();
        for directory in &self.directories { let _ = fs::remove_dir(directory); }
        let _ = fs::remove_dir(&self.root);
    }
}

struct Backend(Child, #[allow(dead_code)] RuntimeFiles);
impl Drop for Backend {
    fn drop(&mut self) { let _ = self.0.kill(); let _ = self.0.wait(); }
}

fn start_backend() -> Result<(Backend, u16), Box<dyn std::error::Error>> {
    let runtime = RuntimeFiles::extract()?;
    let directory = runtime.root.clone();
    let socket = TcpListener::bind("127.0.0.1:18761")?;
    let port = socket.local_addr()?.port();
    drop(socket);
    let mut command = Command::new(directory.join("mc-server.exe"));
    command.current_dir(directory).env("MC_DASHBOARD_PORT", port.to_string());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut backend = Backend(command.spawn()?, runtime);
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() { return Ok((backend, port)); }
        if backend.0.try_wait()?.is_some() { return Err("後端已結束".into()); }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("後端啟動逾時".into())
}

fn backend_request(port: u16, path: &str, method: &str) -> std::io::Result<String> {
    let mut stream = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), Duration::from_secs(2))?;
    stream.set_read_timeout(Some(Duration::from_secs(3)))?;
    write!(stream, "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")?;
    let mut response = String::new();
    stream.read_to_string(&mut response)?;
    Ok(response)
}

fn stop_servers_before_exit(port: u16) {
    if backend_request(port, "/api/shutdown", "POST").is_err() { return; }
    let deadline = Instant::now() + Duration::from_secs(180);
    while Instant::now() < deadline {
        if let Ok(response) = backend_request(port, "/api/shutdown/status", "GET") {
            if response.contains("\"running\":false") { return; }
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let (backend, port) = start_backend()?;
    let event_loop = EventLoop::new();
    use tao::platform::windows::IconExtWindows;
    let icon = tao::window::Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new().with_title("Launcher Dashboard")
        .with_window_icon(icon)
        .with_inner_size(tao::dpi::LogicalSize::new(1440.0, 900.0)).build(&event_loop)?;
    let data_dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("找不到本機應用程式資料目錄")?)
        .join("Class08").join("Dashboard").join("WebView");
    fs::create_dir_all(&data_dir)?;
    let mut context = WebContext::new(Some(data_dir));
    let webview = WebViewBuilder::new_with_web_context(&mut context).with_url(format!("http://127.0.0.1:{port}"))
        .build(&window)?;
    let mut resources = Some((backend, webview, window, context));
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent { event: WindowEvent::CloseRequested, .. } = event {
            stop_servers_before_exit(port);
            resources.take();
            *control_flow = ControlFlow::Exit;
        }
    });
}

fn main() {
    if let Err(error) = run() {
        #[cfg(target_os = "windows")]
        {
            #[link(name = "user32")]
            extern "system" {
                fn MessageBoxW(hwnd: *mut std::ffi::c_void, text: *const u16, title: *const u16, flags: u32) -> i32;
            }
            let text: Vec<u16> = format!("面板啟動失敗。\n{error}").encode_utf16().chain(Some(0)).collect();
            let title: Vec<u16> = "Launcher Dashboard".encode_utf16().chain(Some(0)).collect();
            unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), 0x10); }
        }
    }
}
