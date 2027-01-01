//! Local library actions never take filenames from the web UI.
use crate::{app, find, installed, locate, App, APPS};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    path::{Path, PathBuf},
};

type Result<T> = std::result::Result<T, &'static str>;
const CHANGED: &str = "The installation changed. Reopen Manage apps and try again.";
const BUSY: &str =
    "Close the app and try again. If it is already closed, check folder permissions.";

pub fn marker(dir: &Path, a: &App) -> PathBuf {
    dir.join(format!(".hidden-{}", a.id))
}

fn managed(dir: &Path, a: &App) -> Option<PathBuf> {
    let path = dir.join(a.files[0]);
    (path.is_file() && path.canonicalize().ok().as_ref() == Some(&path)).then_some(path)
}

pub fn lookup(base: &Path, dir: &Path, a: &App) -> Option<PathBuf> {
    managed(dir, a).or_else(|| {
        if marker(dir, a).exists() {
            None
        } else {
            locate(base, a)
        }
    })
}

pub fn snapshot(base: &Path, dir: &Path) -> Value {
    let mut owned = Vec::new();
    let mut hidden = Vec::new();
    for a in APPS {
        if managed(dir, a).is_some() {
            owned.push(a.id)
        } else if marker(dir, a).exists() && locate(base, a).is_some() {
            hidden.push(a.id)
        }
    }
    json!({"managed":owned,"hidden":hidden})
}

// Shared with the final rename during installs. Network requests and version
// checks never hold this lock, so a local uninstall also works offline.
pub fn lock(dir: &Path) -> Result<File> {
    let file = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join("library.lock"))
        .map_err(|_| BUSY)?;
    file.try_lock()
        .map_err(|_| "An installation is finishing. Try again shortly.")?;
    Ok(file)
}

fn hide(dir: &Path, a: &App) -> Result<bool> {
    match File::create_new(marker(dir, a)) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(_) => Err(BUSY),
    }
}

fn change(base: &Path, dir: &Path, verb: &str, a: &App) -> Result<()> {
    let _guard = lock(dir)?;
    match verb {
        "uninstall" => {
            let path = managed(dir, a).ok_or(CHANGED)?;
            // Never follow a link out of the managed folder or remove a Hub
            // executable placed beside the dashboard.
            let fallback = locate(base, a).is_some();
            let marked = fallback && hide(dir, a)?;
            if fs::remove_file(&path).is_err() {
                if marked {
                    let _ = fs::remove_file(marker(dir, a));
                }
                return Err(BUSY);
            }
        }
        "hide" if managed(dir, a).is_none() && find(base, dir, a).is_some() => {
            hide(dir, a)?;
        }
        "restore" if managed(dir, a).is_none() && locate(base, a).is_some() => {
            fs::remove_file(marker(dir, a)).map_err(|_| CHANGED)?;
        }
        _ => return Err(CHANGED),
    }
    Ok(())
}

pub fn handle(base: &Path, dir: &Path, command: &str) -> Option<Value> {
    let (verb, id) = command.split_once(':')?;
    let a = app(id)?;
    if !matches!(verb, "uninstall" | "hide" | "restore") {
        return None;
    }
    let result = change(base, dir, verb, a);
    Some(
        json!({"local":{"id":id,"verb":verb,"error":result.err()},"installed":installed(base,dir)}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_managed_exe_only_and_no_reappearance() {
        let root = tempfile::tempdir().unwrap();
        let base = root.path().canonicalize().unwrap();
        let dir = base.join("Apps");
        fs::create_dir(&dir).unwrap();
        let a = &APPS[0];
        let portable = base.join(a.files[1]);
        let target = dir.join(a.files[0]);
        let neighbor = dir.join(APPS[1].files[0]);
        let prefs = base.join("preferences.json");
        for p in [&target, &portable, &neighbor, &prefs] {
            fs::write(p, b"keep").unwrap();
        }
        for bad in [
            "uninstall:all",
            "uninstall:youtube,netflix",
            "uninstall:../cmd",
            "uninstall:",
            "install:youtube",
            "uninstall:youtube:netflix",
        ] {
            assert!(handle(&base, &dir, bad).is_none());
        }
        assert!(target.is_file());
        let e = handle(&base, &dir, "uninstall:youtube").unwrap();
        assert!(e["local"]["error"].is_null());
        assert!(!target.exists());
        assert_eq!(installed(&base, &dir), vec!["netflix"]);
        for p in [&portable, &neighbor, &prefs] {
            assert_eq!(fs::read(p).unwrap(), b"keep");
        }
        change(&base, &dir, "restore", a).unwrap();
        assert_eq!(find(&base, &dir, a), Some(portable.clone()));
        assert!(change(&base, &dir, "uninstall", a).is_err());
        change(&base, &dir, "hide", a).unwrap();
        assert!(portable.is_file());
        fs::write(&target, b"reinstalled").unwrap();
        assert_eq!(find(&base, &dir, a), Some(target));
    }

    #[cfg(windows)]
    #[test]
    fn locked_app_is_preserved() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = tempfile::tempdir().unwrap();
        let base = root.path().canonicalize().unwrap();
        let dir = base.join("Apps");
        fs::create_dir(&dir).unwrap();
        let a = &APPS[0];
        let path = dir.join(a.files[0]);
        fs::write(base.join(a.files[0]), b"portable").unwrap();
        fs::write(&path, b"installed").unwrap();
        let held = File::options()
            .read(true)
            .share_mode(1)
            .open(&path)
            .unwrap();
        assert_eq!(change(&base, &dir, "uninstall", a), Err(BUSY));
        assert_eq!(fs::read(&path).unwrap(), b"installed");
        assert!(!marker(&dir, a).exists());
        drop(held);
        change(&base, &dir, "uninstall", a).unwrap();
        assert!(!path.exists());
    }
}
