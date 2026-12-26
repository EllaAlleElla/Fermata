fn main() {
    // WinLibs appends its own manifest after Tauri's. Keep Tauri's resource on GNU.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu") && cfg!(windows) {
        let specs = std::process::Command::new("gcc")
            .arg("-dumpspecs")
            .output()
            .expect("gcc");
        let all = String::from_utf8_lossy(&specs.stdout);
        if let Some((_, rest)) = all.split_once("*endfile:") {
            let end = rest.trim_start().lines().next().unwrap_or_default();
            if end.contains("default-manifest.o") {
                let file = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap())
                    .join("fermata.specs");
                let fixed = end.replace("%{!shared:%:if-exists(default-manifest.o%s)}", "");
                std::fs::write(&file, format!("*endfile:\n{fixed}\n\n")).unwrap();
                println!("cargo:rustc-link-arg=-specs={}", file.display());
            }
        }
    }
    tauri_build::build()
}
