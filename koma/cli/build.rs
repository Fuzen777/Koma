//! Embeds the command line's icon in the Windows executable: its own, or the one with the DEV ribbon in Koma Dev.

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
    let icon = if is_dev_build {
        "icons/dev/icon.ico"
    } else {
        "icons/icon.ico"
    };

    tauri_winres::WindowsResource::new()
        // Left out while empty, so Windows keeps showing the file name.
        .set("FileDescription", "")
        .set("ProductName", "Koma")
        .set_icon(icon)
        .compile()
        .expect("embed the command line's icon");
}
