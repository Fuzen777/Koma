//! Embeds the command line's name and icon in its Windows executables: its own, or Koma Dev's with the DEV ribbon.

use std::env;

fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    println!("cargo::rerun-if-changed=icons/icon.ico");
    println!("cargo::rerun-if-changed=icons/dev/icon.ico");
    println!("cargo::rerun-if-env-changed=FUZEN_CHANNEL");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }

    // The same rule as `koma_core::config::IS_DEV_BUILD`, which a build script can't read for the target.
    let is_dev_build = env::var_os("CARGO_CFG_DEBUG_ASSERTIONS").is_some()
        || env::var("FUZEN_CHANNEL").as_deref() == Ok("dev");
    let (app, description, icon) = if is_dev_build {
        ("Koma Dev", "Koma Dev CLI", "icons/dev/icon.ico")
    } else {
        ("Koma", "Koma CLI", "icons/icon.ico")
    };

    tauri_winres::WindowsResource::new()
        // The name Task Manager shows.
        .set("FileDescription", description)
        .set("ProductName", app)
        .set_icon(icon)
        .compile()
        .expect("embed the command line's name and icon");
}
