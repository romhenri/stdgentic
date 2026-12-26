use std::{
    net::{SocketAddr, TcpStream},
    process::{Command, Stdio},
    time::Duration,
};

use std::sync::mpsc::{Receiver, RecvTimeoutError};

pub fn supervise(
    mut command: Command,
    addr: SocketAddr,
    shutdown: Receiver<()>,
    on_start: impl Fn(u32),
) {
    let stopped = |delay| !matches!(shutdown.recv_timeout(delay), Err(RecvTimeoutError::Timeout));
    let tick = Duration::from_secs(1);
    loop {
        // Respect a separately started bridge, including during a quick relaunch.
        if TcpStream::connect(addr).is_ok() {
            if stopped(tick) {
                return;
            }
            continue;
        }
        let mut child = match command.stdin(Stdio::piped()).spawn() {
            Ok(child) => child,
            Err(err) => {
                eprintln!("Cannot start local bridge: {err}");
                if stopped(Duration::from_secs(10)) {
                    return;
                }
                continue;
            }
        };
        let started = std::time::Instant::now();
        on_start(child.id());
        loop {
            if stopped(tick) {
                drop(child.stdin.take());
                let _ = child.wait();
                return;
            }
            match child.try_wait() {
                Ok(None) => continue,
                Ok(Some(status)) => eprintln!("Local bridge exited: {status}"),
                Err(err) => {
                    eprintln!("Cannot monitor local bridge: {err}");
                    drop(child.stdin.take());
                    let _ = child.wait();
                }
            }
            break;
        }
        if started.elapsed() < Duration::from_secs(2) && stopped(tick) {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{net::TcpListener, sync::mpsc, thread, time::Instant};

    #[test]
    fn replaces_exited_bridge_and_closes_on_shutdown() {
        let addr = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap();
        let mut cmd = Command::new("node");
        cmd.arg(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../scripts/claude-bridge.mjs"
        ))
        .arg("--desktop")
        .env("BRIDGE_PORT", addr.port().to_string());
        let (stop, shutdown) = mpsc::channel();
        let (started, pids) = mpsc::channel();
        let worker =
            thread::spawn(move || supervise(cmd, addr, shutdown, |pid| started.send(pid).unwrap()));
        let wait = || {
            let pid = pids.recv_timeout(Duration::from_secs(5)).unwrap();
            let deadline = Instant::now() + Duration::from_secs(3);
            while TcpStream::connect(addr).is_err() {
                assert!(Instant::now() < deadline);
                thread::sleep(Duration::from_millis(25));
            }
            pid
        };
        let first = wait();
        assert!(
            Command::new("kill")
                .arg(first.to_string())
                .status()
                .unwrap()
                .success()
        );
        assert_ne!(first, wait());
        stop.send(()).unwrap();
        worker.join().unwrap();
        assert!(TcpStream::connect(addr).is_err());
    }
}
