use std::{collections::VecDeque, io::{BufRead, BufReader, Read, Write}, path::Path, process::{Child, Command, Stdio}, sync::{Arc, Mutex}};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchConfig {
    pub java_path: String,
    pub server_jar: String,
    pub min_ram_gb: u32,
    pub max_ram_gb: u32,
    pub jvm_args: String,
    #[serde(default)]
    pub launch_args: Vec<String>,
}

#[derive(Clone, Serialize)]
pub struct ProcessLine { pub sequence: u64, pub text: String }

pub struct ServerProcess {
    child: Child,
    max_ram_gb: u32,
    output: Arc<Mutex<VecDeque<ProcessLine>>>,
}

impl ServerProcess {
    pub fn launch(root: &Path, config: LaunchConfig) -> Result<Self, String> {
        if config.min_ram_gb == 0 || config.max_ram_gb < config.min_ram_gb {
            return Err("記憶體設定無效".into());
        }
        let jar = root.join(&config.server_jar);
        if !jar.is_file() { return Err("找不到伺服器 JAR 檔案".into()); }
        let mut command = Command::new(if config.java_path.trim().is_empty() { "java" } else { &config.java_path });
        command.current_dir(root).args(config.jvm_args.split_whitespace())
            .arg(format!("-Xms{}G", config.min_ram_gb)).arg(format!("-Xmx{}G", config.max_ram_gb));
        if config.launch_args.is_empty() { command.arg("-jar").arg(jar).arg("nogui"); }
        else { command.args(config.launch_args); }
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        { use std::os::windows::process::CommandExt; command.creation_flags(0x08000000); }
        let mut child = command.spawn().map_err(|e| format!("Java 啟動失敗：{e}"))?;
        let output = Arc::new(Mutex::new(VecDeque::new()));
        if let Some(stdout) = child.stdout.take() { read_output(stdout, output.clone()); }
        if let Some(stderr) = child.stderr.take() { read_output(stderr, output.clone()); }
        Ok(Self { child, output, max_ram_gb: config.max_ram_gb })
    }

    pub fn metrics_target(&mut self) -> Option<(u32, u32)> {
        if matches!(self.child.try_wait(), Ok(None)) { Some((self.child.id(), self.max_ram_gb)) } else { None }
    }

    pub fn snapshot(&mut self, after: u64) -> (bool, Vec<ProcessLine>) {
        let running = matches!(self.child.try_wait(), Ok(None));
        let lines = self.output.lock().unwrap().iter().filter(|line| line.sequence > after).cloned().collect();
        (running, lines)
    }

    pub fn request_player_list(&mut self) -> Result<u64, String> {
        let sequence = self.output.lock().unwrap().back().map_or(0, |line| line.sequence);
        let stdin = self.child.stdin.as_mut().ok_or("伺服器未執行")?;
        writeln!(stdin, "list uuids").and_then(|_| stdin.flush()).map_err(|e| e.to_string())?;
        Ok(sequence)
    }

    pub fn request_player_location(&mut self, player: &str, dimension: &str) -> Result<u64, String> {
        if player.is_empty() || player.len() > 16 || !player.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
            return Err("玩家名稱無效".into());
        }
        let dimension = match dimension {
            "minecraft:overworld" | "minecraft:the_nether" | "minecraft:the_end" => dimension,
            _ => return Err("維度無效".into()),
        };
        let sequence = self.output.lock().unwrap().back().map_or(0, |line| line.sequence);
        self.send_command(&format!("execute in {dimension} as @a[name={player},limit=1] run data get entity @s Pos"))?;
        Ok(sequence)
    }

    pub fn location_result_after(&mut self, sequence: u64) -> Option<Option<String>> {
        let (_, lines) = self.snapshot(sequence);
        for line in lines {
            if let Some(coords) = parse_player_location(&line.text) { return Some(Some(coords)); }
            if line.text.contains("Failed to execute") || line.text.contains("No entity was found") {
                return Some(None);
            }
        }
        None
    }

    pub fn request_stop(&mut self) -> Result<(), String> {
        if !matches!(self.child.try_wait(), Ok(None)) { return Ok(()); }
        let stdin = self.child.stdin.as_mut().ok_or("伺服器控制台不可用")?;
        writeln!(stdin, "save-all flush\nstop").and_then(|_| stdin.flush()).map_err(|e| e.to_string())
    }

    pub fn send_command(&mut self, command: &str) -> Result<(), String> {
        if command.is_empty() || command.len() > 512 || command.contains(['\r', '\n']) {
            return Err("指令無效".into());
        }
        if !matches!(self.child.try_wait(), Ok(None)) { return Err("伺服器未執行".into()); }
        let stdin = self.child.stdin.as_mut().ok_or("伺服器控制台不可用")?;
        writeln!(stdin, "{command}").and_then(|_| stdin.flush()).map_err(|e| e.to_string())
    }

    pub fn player_list_after(&mut self, sequence: u64) -> Option<Vec<(String, String)>> {
        let (_, lines) = self.snapshot(sequence);
        lines.iter().find_map(|line| parse_player_list(&line.text))
    }
}

fn parse_player_list(line: &str) -> Option<Vec<(String, String)>> {
    let (prefix, list) = line.split_once("players online:")?;
    if !prefix.contains("There are ") { return None; }
    let mut players = Vec::new();
    for entry in list.trim().split(',').filter(|entry| !entry.trim().is_empty()) {
        let (name, uuid) = entry.trim().rsplit_once(" (")?;
        let uuid = uuid.strip_suffix(')')?;
        if uuid.len() != 36 || !uuid.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) { b == b'-' } else { b.is_ascii_hexdigit() }
        }) { return None; }
        players.push((uuid.to_ascii_lowercase(), name.to_string()));
    }
    Some(players)
}

fn parse_player_location(line: &str) -> Option<String> {
    let (_, values) = line.split_once("has the following entity data:")?;
    let values = values.trim().trim_start_matches('[').trim_end_matches(']');
    let coords = values.split(',').map(str::trim).collect::<Vec<_>>();
    let numbers = coords.iter().map(|value| value.trim_end_matches(['d', 'D', 'f', 'F']).parse::<f64>()).collect::<Result<Vec<_>, _>>().ok()?;
    if numbers.len() != 3 || numbers.iter().any(|value| !value.is_finite()) { return None; }
    Some(numbers.iter().map(|value| format!("{:.0}", value.floor())).collect::<Vec<_>>().join(", "))
}

fn read_output(stream: impl Read + Send + 'static, output: Arc<Mutex<VecDeque<ProcessLine>>>) {
    std::thread::spawn(move || {
        for line in BufReader::new(stream).lines().map_while(Result::ok) {
            let mut lines = output.lock().unwrap();
            let sequence = lines.back().map_or(1, |line| line.sequence + 1);
            lines.push_back(ProcessLine { sequence, text: line });
            if lines.len() > 1000 { lines.pop_front(); }
        }
    });
}

impl Drop for ServerProcess {
    fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); }
}
