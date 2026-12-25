#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      #[cfg(all(target_os = "macos", not(debug_assertions)))]
      if let Err(error) = start_bridge(app) {
        eprintln!("Claude bridge unavailable: {error}");
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(all(target_os = "macos", not(debug_assertions)))]
fn start_bridge(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
  use std::{env, net::TcpStream, process::{Command, Stdio}, thread, time::Duration};
  use tauri::Manager;

  let ready = || TcpStream::connect("127.0.0.1:4141").is_ok();
  if ready() {
    return Ok(()); // A separately started bridge owns its own lifetime.
  }

  // Finder launches with a minimal PATH, without shell startup files.
  let home = app.path().home_dir()?;
  let mut paths = vec![home.join(".local/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()];
  paths.extend(env::split_paths(&env::var_os("PATH").unwrap_or_default()));
  let mut child = Command::new("node")
    .arg(app.path().resource_dir()?.join("claude-bridge.mjs"))
    .arg("--desktop")
    .env("PATH", env::join_paths(paths)?)
    .stdin(Stdio::piped())
    .spawn()?;

  // The first model picker queries the bridge immediately on mount.
  for _ in 0..100 {
    if let Some(status) = child.try_wait()? {
      return Err(format!("node exited with {status}").into());
    }
    if ready() {
      break;
    }
    thread::sleep(Duration::from_millis(15));
  }
  app.manage(child.stdin.take().expect("piped stdin"));
  thread::spawn(move || { let _ = child.wait(); });
  Ok(())
}
