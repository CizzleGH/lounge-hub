//! The web UI can only select known service IDs. URLs, filenames and
//! verification data come from the native catalog, never from IPC.
use crate::{App, APPS};
use semver::Version;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};

type Result<T> = std::result::Result<T, &'static str>;
const LIMIT: u64 = 128 * 1024 * 1024;
const NETWORK: &str = "Connection failed. Check your internet and retry.";
const INVALID: &str = "Could not verify this release. Check again later.";
const DISK: &str = "Could not write to the apps folder. Check free space and permissions.";
const CHANGED: &str = "App changed. Check for updates again.";
const BUSY: &str = "Close the app and try again.";

#[derive(Debug)]
struct Release {
    version: Version,
    url: String,
    size: u64,
    digest: String,
}

fn release(app: &App, r: &Value) -> Option<Release> {
    if r["draft"] != false {
        return None;
    }
    let tag = r["tag_name"].as_str()?;
    let version = Version::parse(tag.strip_prefix('v')?).ok()?;
    if !version.build.is_empty() || r["prerelease"] != !version.pre.is_empty() {
        return None;
    }
    let file = app.files[0];
    let url = format!(
        "https://github.com/CizzleGH/lounge-for-{}/releases/download/{tag}/{file}",
        app.id
    );
    let asset = r["assets"]
        .as_array()?
        .iter()
        .find(|a| a["name"] == file && a["state"] == "uploaded")?;
    let size = asset["size"].as_u64()?;
    let digest = asset["digest"].as_str()?.strip_prefix("sha256:")?;
    if asset["browser_download_url"] != url
        || !(1..=LIMIT).contains(&size)
        || digest.len() != 64
        || !digest.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    Some(Release {
        version,
        url,
        size,
        digest: digest.to_ascii_lowercase(),
    })
}

fn get(agent: &ureq::Agent, url: &str, seconds: u64) -> Result<ureq::Response> {
    for attempt in 0..2 {
        match agent.get(url).timeout(Duration::from_secs(seconds)).call() {
            Ok(r) if r.status() == 200 => return Ok(r),
            Err(ureq::Error::Status(403 | 429, _)) => {
                return Err("GitHub request limit reached. Try again later.")
            }
            Err(ureq::Error::Status(500..=599, _)) | Err(ureq::Error::Transport(_))
                if attempt == 0 =>
            {
                std::thread::sleep(Duration::from_millis(800));
            }
            _ => return Err(NETWORK),
        }
    }
    Err(NETWORK)
}

fn catalog(agent: &ureq::Agent, app: &App) -> Result<Vec<Release>> {
    let url = format!(
        "https://api.github.com/repos/CizzleGH/lounge-for-{}/releases?per_page=30",
        app.id
    );
    let response = get(agent, &url, 15)?;
    let rows: Vec<Value> = serde_json::from_reader(response.into_reader().take(4 * 1024 * 1024))
        .map_err(|_| INVALID)?;
    let mut items: Vec<_> = rows.iter().filter_map(|r| release(app, r)).collect();
    // Prefer stable. A beta-only app can graduate to a newer stable build.
    items.sort_by(|a, b| {
        (b.version.pre.is_empty(), &b.version).cmp(&(a.version.pre.is_empty(), &a.version))
    });
    let best = items.first().ok_or(INVALID)?;
    if !best.version.pre.is_empty()
        && rows
            .iter()
            .any(|r| r["draft"] == false && r["prerelease"] == false)
    {
        return Err(INVALID);
    }
    Ok(items)
}

fn hash(path: &Path) -> Result<String> {
    let mut f = File::open(path).map_err(|_| BUSY)?;
    let mut h = Sha256::new();
    std::io::copy(&mut Read::by_ref(&mut f).take(LIMIT + 1), &mut h).map_err(|_| BUSY)?;
    Ok(format!("{:x}", h.finalize()))
}

struct Plan {
    releases: Vec<Release>,
    previous: Option<(PathBuf, String)>,
    action: &'static str,
}
impl Plan {
    fn check(base: &Path, dir: &Path, app: &App, releases: Vec<Release>) -> Result<Self> {
        let previous = crate::find(base, dir, app)
            .map(|p| hash(&p).map(|h| (p, h)))
            .transpose()?;
        let action = match &previous {
            None => "install",
            Some((path, digest)) => match releases.iter().find(|r| &r.digest == digest) {
                Some(installed) if installed.version < releases[0].version => "update",
                Some(_) => "current",
                None if path.parent() == Some(dir) => "unknown",
                None => "copy",
            },
        };
        Ok(Self {
            releases,
            previous,
            action,
        })
    }
    fn status(&self, app: &App) -> Value {
        let target = &self.releases[0];
        let installed = self
            .previous
            .as_ref()
            .and_then(|(_, d)| self.releases.iter().find(|r| r.digest == *d));
        json!({"id":app.id,"action":self.action,"version":target.version.to_string(),
        "beta":!target.version.pre.is_empty(),"bytes":target.size,
        "local":installed.map(|r|r.version.to_string())})
    }
}

fn verify(
    mut stream: impl Read,
    output: &mut impl Write,
    r: &Release,
    mut progress: impl FnMut(u64),
) -> Result<()> {
    let mut buf = [0; 65536];
    let mut h = Sha256::new();
    let mut size = 0;
    let mut last = 0;
    loop {
        let n = stream.read(&mut buf).map_err(|_| NETWORK)?;
        if n == 0 {
            break;
        }
        size += n as u64;
        if size > r.size {
            return Err(INVALID);
        }
        h.update(&buf[..n]);
        output.write_all(&buf[..n]).map_err(|_| DISK)?;
        let percent = size * 100 / r.size;
        if percent >= last + 3 {
            last = percent;
            progress(percent)
        }
    }
    if size != r.size || format!("{:x}", h.finalize()) != r.digest {
        return Err(INVALID);
    }
    Ok(())
}

fn apply(
    base: &Path,
    dir: &Path,
    app: &App,
    plan: &Plan,
    input: impl Read,
    progress: impl FnMut(u64),
) -> Result<()> {
    if !matches!(plan.action, "install" | "update" | "copy") {
        return Err(CHANGED);
    }
    // Same-volume temp file. The old executable stays usable until the
    // complete, verified replacement can be installed in one rename.
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| DISK)?;
    verify(input, &mut tmp, &plan.releases[0], progress)?;
    tmp.as_file().sync_all().map_err(|_| DISK)?;
    let dest = dir.join(app.files[0]);
    if crate::find(base, dir, app).as_ref() != plan.previous.as_ref().map(|p| &p.0) {
        return Err(CHANGED);
    }
    if let Some((path, digest)) = &plan.previous {
        if hash(path)? != *digest {
            return Err(CHANGED);
        }
        if path == &dest {
            tmp.persist(dest).map_err(|_| BUSY)?;
            return Ok(());
        }
    }
    tmp.persist_noclobber(dest).map_err(|_| CHANGED)?;
    Ok(())
}

pub fn start(
    base: PathBuf,
    dir: PathBuf,
    notify: impl Fn(Value) + Send + 'static,
) -> std::sync::mpsc::SyncSender<String> {
    let (tx, rx) = std::sync::mpsc::sync_channel::<String>(1);
    std::thread::spawn(move || {
        let agent = ureq::AgentBuilder::new()
            .https_only(true)
            .redirects(4)
            .timeout_connect(Duration::from_secs(8))
            .user_agent(concat!("Lounge-Hub/", env!("CARGO_PKG_VERSION")))
            .build();
        let mut plans = HashMap::<&str, Plan>::new();
        for command in rx {
            let result = (|| -> Result<()> {
                let lock = File::options()
                    .read(true)
                    .write(true)
                    .create(true)
                    .truncate(false)
                    .open(dir.join("manager.lock"))
                    .map_err(|_| DISK)?;
                lock.try_lock()
                    .map_err(|_| "Another Hub is managing apps. Try again shortly.")?;
                let (op, ids) = command.split_once(':').ok_or(INVALID)?;
                for app in APPS
                    .iter()
                    .filter(|a| ids == "all" || ids.split(',').any(|id| id == a.id))
                {
                    let id = app.id;
                    let result = (|| -> Result<Plan> {
                        if op == "check" {
                            plans.remove(id);
                            notify(json!({"checking":id}));
                            return Plan::check(&base, &dir, app, catalog(&agent, app)?);
                        }
                        let plan = plans.remove(id).ok_or(CHANGED)?;
                        if !matches!(op, "install" | "update" | "copy") || plan.action != op {
                            return Err(CHANGED);
                        }
                        notify(json!({"progress":id,"percent":0}));
                        let response = get(&agent, &plan.releases[0].url, 180)?;
                        apply(&base, &dir, app, &plan, response.into_reader(), |p| {
                            notify(json!({"progress":id,"percent":p}))
                        })?;
                        Plan::check(&base, &dir, app, plan.releases)
                    })();
                    match result {
                        Ok(plan) => {
                            notify(json!({"package":plan.status(app),"saved":op!="check"}));
                            plans.insert(id, plan);
                        }
                        Err(error) => {
                            notify(json!({"package":{"id":id,"action":"retry","error":error}}))
                        }
                    }
                }
                Ok(())
            })();
            notify(
                json!({"done":true,"installed":crate::installed(&base,&dir),"error":result.err()}),
            );
        }
    });
    tx
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app;
    use std::fs;
    fn row(tag: &str, data: &[u8]) -> Value {
        let file = APPS[0].files[0];
        json!({"tag_name":tag,"draft":false,"prerelease":tag.contains('-'),"assets":[{
            "name":file,"state":"uploaded","size":data.len(),"digest":format!("sha256:{:x}",Sha256::digest(data)),
            "browser_download_url":format!("https://github.com/CizzleGH/lounge-for-youtube/releases/download/{tag}/{file}")
        }]})
    }
    fn builds() -> Vec<Release> {
        [row("v0.2.0", b"new"), row("v0.1.0", b"old")]
            .iter()
            .map(|r| release(&APPS[0], r).unwrap())
            .collect()
    }
    #[test]
    fn rejects_untrusted_metadata() {
        for tag in ["v0.1.2-beta.1", "v0.1.0"] {
            let good = row(tag, b"abc");
            assert!(release(&APPS[0], &good).is_some());
            assert!(release(&APPS[1], &good).is_none());
            for (k, v) in [
                ("digest", Value::Null),
                ("name", json!("file.exe")),
                ("size", json!(LIMIT + 1)),
                ("browser_download_url", json!("https://example.org")),
            ] {
                let mut bad = good.clone();
                bad["assets"][0][k] = v;
                assert!(release(&APPS[0], &bad).is_none());
            }
        }
    }
    #[test]
    fn installs_and_promotes_only_verified_bytes() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().canonicalize().unwrap();
        let base = dir.join("portable");
        let app = app("youtube").unwrap();
        let path = dir.join(app.files[0]);
        let check = || Plan::check(&base, &dir, app, builds()).unwrap();
        let fresh = check();
        assert_eq!(fresh.action, "install");
        apply(&base, &dir, app, &fresh, &b"new"[..], |_| {}).unwrap();
        assert_eq!(check().action, "current");
        fs::write(&path, b"old").unwrap();
        let update = check();
        assert_eq!(update.action, "update");
        for bad in ["no", "bad", "long"] {
            assert!(apply(&base, &dir, app, &update, bad.as_bytes(), |_| {}).is_err());
            assert_eq!(fs::read(&path).unwrap(), b"old");
        }
        fs::write(&path, b"other").unwrap();
        assert!(apply(&base, &dir, app, &update, &b"new"[..], |_| {}).is_err());
        assert_eq!(check().action, "unknown");
        fs::write(&path, b"old").unwrap();
        apply(&base, &dir, app, &check(), &b"new"[..], |_| {}).unwrap();
        assert_eq!(fs::read(path).unwrap(), b"new");
    }
    #[test]
    fn keeps_portable_copy() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().canonicalize().unwrap();
        let dir = base.join("managed");
        fs::create_dir(&dir).unwrap();
        let app = &APPS[0];
        let old = base.join(app.files[1]);
        fs::write(&old, b"old").unwrap();
        let plan = Plan::check(&base, &dir, app, builds()).unwrap();
        assert_eq!(plan.action, "update");
        apply(&base, &dir, app, &plan, &b"new"[..], |_| {}).unwrap();
        assert_eq!(fs::read(old).unwrap(), b"old");
        assert_eq!(
            crate::find(&base, &dir, app).unwrap(),
            dir.join(app.files[0])
        );
    }
}
