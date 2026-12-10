// The exe's icon and manifest. The manifest declares per-monitor DPI awareness (a blurry window on
// a laptop at 150% looks broken, not merely soft) and Windows 10/11 compatibility.
//
// FIRE_ICON=open-code builds Fire Open Code's exe: the same program with its own icon (app-open.rc), because the
// icon Explorer, a pinned shortcut and the Start menu show is the one built in. scripts/build-open.mjs sets it and
// builds into its own target folder, so Fire Code's exe keeps the orange icon.
fn main() {
    println!("cargo:rerun-if-changed=app.rc");
    println!("cargo:rerun-if-changed=app-open.rc");
    println!("cargo:rerun-if-changed=app.manifest");
    println!("cargo:rerun-if-changed=assets/sun.ico");
    println!("cargo:rerun-if-changed=assets/open-code.ico");
    println!("cargo:rerun-if-env-changed=FIRE_ICON");
    let rc = if std::env::var("FIRE_ICON").as_deref() == Ok("open-code") { "app-open.rc" } else { "app.rc" };
    embed_resource::compile(rc, embed_resource::NONE)
        .manifest_optional()
        .expect("embedding the icon and manifest failed");
}