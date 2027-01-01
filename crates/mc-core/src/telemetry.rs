use std::collections::VecDeque;
use sysinfo::{Pid, ProcessesToUpdate, System};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreUsage { index: usize, percent: f32, is_hot: bool }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Telemetry {
    available: bool,
    host_cpu_percent: f32,
    host_ram_used_gb: f64,
    host_ram_total_gb: f64,
    java_cpu_percent: f32,
    java_ram_used_gb: f64,
    java_ram_alloc_gb: f64,
    tps: Option<f32>,
    mspt: Option<f32>,
    server_tick_count: Option<u64>,
    server_ping_ms: Option<u32>,
    cores: Vec<CoreUsage>,
    host_ram_history_gb: Vec<f64>,
    java_ram_history_gb: Vec<f64>,
    ram_history_labels: Vec<String>,
}

impl Telemetry {
    pub fn set_game_metrics(&mut self, tps: Option<f32>, mspt: Option<f32>) {
        self.tps = tps;
        self.mspt = mspt;
    }
}

pub struct Monitor {
    system: System,
    history: VecDeque<(u64, f64, f64)>,
    last_pid: Option<u32>,
}

impl Default for Monitor {
    fn default() -> Self { Self { system: System::new(), history: VecDeque::new(), last_pid: None } }
}

impl Monitor {
    pub fn sample(&mut self, target: Option<(u32, u32)>) -> Telemetry {
        let pid = target.map(|(pid, _)| pid);
        if pid != self.last_pid { self.history.clear(); self.last_pid = pid; }
        self.system.refresh_cpu_usage();
        self.system.refresh_memory();
        let mut java_cpu = 0.0;
        let mut java_ram = 0.0;
        if let Some((pid, _)) = target {
            let pid = Pid::from_u32(pid);
            self.system.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
            if let Some(process) = self.system.process(pid) {
                java_cpu = (process.cpu_usage() / self.system.cpus().len().max(1) as f32).clamp(0.0, 100.0);
                java_ram = process.memory() as f64 / 1_073_741_824.0;
            }
        }
        let host_ram = self.system.used_memory() as f64 / 1_073_741_824.0;
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs();
        if self.history.back().map_or(true, |(time, _, _)| now > *time) {
            self.history.push_back((now, host_ram, java_ram));
            if self.history.len() > 60 { self.history.pop_front(); }
        }
        Telemetry {
            available: true, host_cpu_percent: self.system.global_cpu_usage(), host_ram_used_gb: host_ram,
            host_ram_total_gb: self.system.total_memory() as f64 / 1_073_741_824.0,
            java_cpu_percent: java_cpu, java_ram_used_gb: java_ram,
            java_ram_alloc_gb: target.map_or(0.0, |(_, max)| max as f64),
            tps: None, mspt: None, server_tick_count: None, server_ping_ms: None,
            cores: self.system.cpus().iter().enumerate().map(|(index, cpu)| CoreUsage {
                index, percent: cpu.cpu_usage(), is_hot: cpu.cpu_usage() >= 80.0,
            }).collect(),
            host_ram_history_gb: self.history.iter().map(|(_, host, _)| *host).collect(),
            java_ram_history_gb: self.history.iter().map(|(_, _, java)| *java).collect(),
            ram_history_labels: self.history.iter().map(|(time, _, _)| time.to_string()).collect(),
        }
    }
}
