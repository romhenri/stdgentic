#[cfg(all(target_os = "macos", not(debug_assertions)))]
mod bridge;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_dialog::init())
    .setup(|app| {
      #[cfg(all(target_os = "macos", not(debug_assertions)))]
      if let Err(error) = start_bridge(app) {
        eprintln!("Local bridge unavailable: {error}");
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
  use std::{env, net::TcpStream, process::Command, thread, time::Duration};
  use tauri::Manager;

  // Finder launches with a minimal PATH, without shell startup files.
  let home = app.path().home_dir()?;
  let mut paths = vec![home.join(".local/bin"), "/opt/homebrew/bin".into(), "/usr/local/bin".into()];
  paths.extend(env::split_paths(&env::var_os("PATH").unwrap_or_default()));
  let mut command = Command::new("node");
  command.arg(app.path().resource_dir()?.join("claude-bridge.mjs"))
    .arg("--desktop")
    .env_remove("BRIDGE_PORT")
    .env("PATH", env::join_paths(paths)?);

  let addr = "127.0.0.1:4141".parse()?;
  let (stop, shutdown) = std::sync::mpsc::channel::<()>();
  app.manage(stop);
  thread::spawn(move || bridge::supervise(command, addr, shutdown, |_| {}));

  // The first model picker queries the bridge immediately on mount.
  for _ in 0..100 {
    if TcpStream::connect(addr).is_ok() {
      break;
    }
    thread::sleep(Duration::from_millis(15));
  }
  Ok(())
}
