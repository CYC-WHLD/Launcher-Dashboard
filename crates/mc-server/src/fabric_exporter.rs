use std::{io::{Read, Write}, net::{SocketAddr, TcpStream}, path::Path, time::Duration};

/// Read only the selected server's locally configured FabricExporter endpoint.
pub fn read_metrics(root: &Path) -> (Option<f32>, Option<f32>) {
    let Ok(config) = std::fs::read_to_string(root.join("config/exporter.properties")) else { return (None, None) };
    let port = config.lines().filter_map(|line| line.split_once('=')).find_map(|(key, value)| {
        if key.trim() == "server-port" { value.trim().parse::<u16>().ok() } else { None }
    }).unwrap_or(25585);
    if port == 0 { return (None, None); }
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let timeout = Duration::from_millis(800);
    let Ok(mut stream) = TcpStream::connect_timeout(&address, timeout) else { return (None, None) };
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    if stream.write_all(b"GET /metrics HTTP/1.0\r\nHost: localhost\r\nConnection: close\r\n\r\n").is_err() { return (None, None); }
    let mut response = String::new();
    if stream.take(2_000_000).read_to_string(&mut response).is_err() { return (None, None); }
    if !response.starts_with("HTTP/1.0 200") && !response.starts_with("HTTP/1.1 200") { return (None, None); }
    let Some((_, body)) = response.split_once("\r\n\r\n") else { return (None, None) };
    (metric(body, "minecraft_tps"), metric(body, "minecraft_mspt"))
}

fn metric(body: &str, name: &str) -> Option<f32> {
    body.lines().filter_map(|line| {
        let (key, value) = line.split_once(char::is_whitespace)?;
        if key != name && !key.strip_prefix(name).is_some_and(|rest| rest.starts_with('{')) { return None; }
        value.split_whitespace().next()?.parse::<f32>().ok().filter(|v| v.is_finite() && *v >= 0.0)
    }).next()
}

#[cfg(test)]
mod tests {
    use super::metric;
    #[test]
    fn reads_named_metrics() {
        let body = "# TYPE minecraft_tps gauge\nminecraft_tps 19.95\nminecraft_mspt{window=\"1m\"} 8.2\n";
        assert_eq!(metric(body, "minecraft_tps"), Some(19.95));
        assert_eq!(metric(body, "minecraft_mspt"), Some(8.2));
        assert_eq!(metric("minecraft_tps NaN", "minecraft_tps"), None);
    }
}
