#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::{env,fs,io::Write,path::{Path,PathBuf},process::Command,time::{Duration, Instant}};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Fullscreen, Icon, WindowBuilder},
};
use wry::{NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

#[cfg(feature="github-updates")]
mod updates;
mod manager;
mod library;

struct App {
    id: &'static str,
    name: &'static str,
    folder: &'static str,
    files: &'static [&'static str],
}

macro_rules! app {
    ($id:literal,$label:literal,$pkg:literal) => {
        App { id:$id, name:$label, folder:concat!("Lounge for ", $label),
            files:&[concat!("Lounge-for-", $pkg, "-Windows-x64.exe")] }
    }
}
const APPS:&[App] = &[
    App {id:"youtube",name:"YouTube",folder:"YouTube TV",files:&["Lounge-for-YouTube-Windows-x64.exe","Lounge.exe"]},
    App {id:"netflix",name:"Netflix",folder:"Lounge for Netflix",files:&["Lounge-for-Netflix-Windows-x64.exe","Lounge for Netflix.exe"]},
    app!("disney-plus","Disney Plus","DisneyPlus"),
    app!("crunchyroll","Crunchyroll","Crunchyroll"),
    app!("twitch","Twitch","Twitch"),
    app!("spotify","Spotify","Spotify"),
    app!("prime-video","Prime Video","Prime-Video"),
    app!("hbo-max","HBO Max","HBO-Max"),
    app!("hulu","Hulu","Hulu"),
    app!("kick","KICK","KICK"),
    app!("apple-tv","Apple TV","Apple-TV"),
];

fn app(id:&str)->Option<&'static App>{
    APPS.iter().find(|app|app.id==id)
}

// Only trust the Hub directory, or the sibling layout of a source build.
fn locate(base:&Path, app:&App)->Option<PathBuf>{
    let mut roots=vec![base.to_owned()];
    let project=if base.ends_with("dist"){base.parent()?}else{base};
    if project.ends_with("Lounge Hub"){
        if let Some(root)=project.parent(){roots.push(root.to_owned());}
    }
    for root in roots {
        let folder=root.join(app.folder);
        let dist=folder.join("dist");
        for dir in [&root,&dist,&folder] {
            for file in app.files {
                let path=dir.join(file);
                if path.is_file() && path.canonicalize().ok().as_deref()==Some(path.as_path()) {
                    return Some(path);
                }
            }
        }
    }
    None
}

fn find(base:&Path,dir:&Path,app:&App)->Option<PathBuf>{
    library::lookup(base,dir,app)
}

fn installed(base:&Path,dir:&Path)->Vec<&'static str>{
    APPS.iter().filter(|a|find(base,dir,a).is_some()).map(|a|a.id).collect()
}

fn save(path:&Path, state:&Value)->std::io::Result<()> {
    let mut file=tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    file.write_all(state.to_string().as_bytes())?;
    file.persist(path)?;
    Ok(())
}

fn parse_action(message:&str)->Option<(&str,&'static App)>{
    let (verb,id)=message.split_once(':')?;
    if verb!="launch"{return None}
    Some((verb,app(id)?))
}

fn main()->wry::Result<()>{
    let events=EventLoopBuilder::<String>::with_user_event().build();
    let data=PathBuf::from(env::var_os("LOCALAPPDATA").expect("Windows app data")).join("LoungeHub");
    fs::create_dir_all(&data).expect("Create Hub profile");
    let state=data.join("preferences.json");
    let prefs=fs::read(&state).ok().and_then(|bytes|serde_json::from_slice::<Value>(&bytes).ok()).unwrap_or(json!({}));
    let base=env::current_exe().unwrap().canonicalize().unwrap().parent().unwrap().to_owned();
    let dir=data.join("Apps");
    fs::create_dir_all(&dir).expect("Create the Hub apps directory");
    let dir=dir.canonicalize().expect("Resolve Hub apps directory");
    let local_dir=data.canonicalize().ok().map(|p|p.join("Apps"));
    let worker_proxy=events.create_proxy();
    let worker=manager::start(base.clone(),dir.clone(),move|msg|{
        let _=worker_proxy.send_event(format!("@{msg}"));
    });
    let window=WindowBuilder::new().with_title("Lounge Hub")
        .with_window_icon(Icon::from_resource(101,Some((32,32).into())).ok())
        .with_taskbar_icon(Icon::from_resource(101,Some((64,64).into())).ok())
        .with_inner_size(LogicalSize::new(1280,720))
        .with_min_inner_size(LogicalSize::new(800,490))
        .with_fullscreen((prefs.get("fullscreen")!=Some(&Value::Bool(false))).then_some(Fullscreen::Borderless(None)))
        .build(&events).expect("Create Hub window");
    let artwork = |id: &str| match id {
        "youtube" => include_str!("brands/youtube.svg"),
        "netflix" => include_str!("brands/netflix.svg"),
        "disney-plus" => include_str!("brands/disney-plus.svg"),
        "crunchyroll" => include_str!("brands/crunchyroll.svg"),
        "twitch" => include_str!("brands/twitch.svg"),
        "spotify" => include_str!("brands/spotify.svg"),
        "prime-video" => include_str!("brands/prime-video.svg"),
        "hbo-max" => include_str!("brands/hbo-max.svg"),
        "hulu" => include_str!("brands/hulu.svg"),
        "kick" => include_str!("brands/kick.svg"),
        "apple-tv" => include_str!("brands/apple-tv.svg"),
        _ => unreachable!("Unknown app"),
    };
    let config=json!({"apps":APPS.iter().map(|a|json!({"id":a.id,"name":a.name,"file":a.files[0],"artwork":artwork(a.id)})).collect::<Vec<_>>(),
        "library":library::snapshot(&base,&dir),
        "autoCheck":env::var_os("LOUNGE_DISABLE_UPDATES").is_none(),
        "installed":installed(&base,&dir),"prefs":prefs,"version":env!("CARGO_PKG_VERSION")});
    let html=include_str!("hub.html")
        .replace("/*STYLE*/",include_str!("hub.css"))
        .replace("/*SCRIPT*/",include_str!("hub.js"))
        .replace("/*CONFIG*/",&config.to_string().replace('<',"\\u003c"));
    let mut context=WebContext::new(Some(data.join("WebView")));
    let proxy=events.create_proxy();
    let web=WebViewBuilder::new_with_web_context(&mut context)
        .with_background_color((9,11,19,255))
        .with_browser_accelerator_keys(false)
        // WebView2 reports the embedded NavigateToString document as a data URL.
        // Accept only this initial document and reject all subsequent navigation.
        .with_navigation_handler({
            let first=std::cell::Cell::new(true);
            move |s| first.replace(false) && (s=="about:blank" || s.starts_with("data:text/html"))
        })
        .with_new_window_req_handler(|_,_|NewWindowResponse::Deny)
        .with_ipc_handler(move|req|{
            if !req.body().starts_with('@') && req.body().len()<2048{let _=proxy.send_event(req.body().clone());}
        }).with_html(html).build(&window)?;
    #[cfg(feature="github-updates")]
    updates::start(data.clone());
    let mut last_launch=None::<Instant>;
    events.run(move|event,_,flow|{
        *flow=ControlFlow::Wait;
        let send=|mut event:Value| {
            if event.get("installed").is_some(){
                event["installed"]=json!(installed(&base,&dir));
                event["library"]=library::snapshot(&base,&dir);
            }
            let _=web.evaluate_script(&format!("window.receive({event})"));
        };
        let rescan=||send(json!({"installed":installed(&base,&dir)}));
        match event {
            Event::WindowEvent{event:WindowEvent::CloseRequested,..}=> *flow=ControlFlow::Exit,
            Event::WindowEvent{event:WindowEvent::Resized(size),..} if size.width>0 && size.height>0=>{
                let _=web.set_bounds(wry::Rect{size:size.into(),..Default::default()});
            }
            Event::WindowEvent{event:WindowEvent::Focused(focus),..}=>{
                let _=web.set_memory_usage_level(if focus{wry::MemoryUsageLevel::Normal}else{wry::MemoryUsageLevel::Low});
                if focus{rescan();}
            }
            Event::UserEvent(msg)=>match msg.as_str(){
                "close"=>*flow=ControlFlow::Exit,
                "refresh"=>rescan(),
                text if text.starts_with('@')=>{
                    if let Ok(data)=serde_json::from_str::<Value>(&text[1..]){send(data)}
                }
                text if text.starts_with("local:")=>{
                    if local_dir.as_ref()!=Some(&dir) || dir.canonicalize().ok().as_ref()!=Some(&dir) {
                        send(json!({"local":{"error":"The Apps folder has moved or is linked. Check the folder and reopen the Hub."}}));
                    } else if let Some(event)=library::handle(&base,&dir,&text[6..]){send(event);}
                }
                text if text.starts_with("manage:")=>{
                    if worker.try_send(text[7..].to_owned()).is_err(){
                        send(json!({"done":true,"error":"App manager is busy. Try again shortly."}));
                    }
                }
                "fullscreen"=>{
                    let on=window.fullscreen().is_none();
                    window.set_fullscreen(on.then(||Fullscreen::Borderless(window.current_monitor())));
                    send(json!({"fullscreen":on}));
                }
                text if text.starts_with("save:")=>{
                    if let Ok(value @ Value::Object(_))=serde_json::from_str::<Value>(&text[5..]){
                        if save(&state,&value).is_err(){send(json!({"error":"Could not save your layout."}));}
                    }
                }
                text=>{
                    let Some((_,service))=parse_action(text) else{return};
                    if last_launch.is_some_and(|t|t.elapsed()<Duration::from_millis(800)){return}
                    last_launch=Some(Instant::now());
                    if let Some(path)=find(&base,&dir,service){
                        match Command::new(&path).current_dir(path.parent().unwrap()).spawn(){
                            Ok(mut child)=>{
                                std::thread::spawn(move||{let _=child.wait();});
                                send(json!({"launched":service.id}));
                            }
                            Err(_)=>send(json!({"error":"Could not launch this app. Check the file permissions."})),
                        }
                    }else{
                        rescan();
                        send(json!({"error":"App not found. Select it again to install it."}));
                    }
                }
            },
            _=>{}
        }
    })
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn only_known_apps_and_actions(){
        for token in ["launch:../cmd","launch:youtube?x","launch:NETFLIX","releases:https://example.com","install:spotify","powershell","launch:"]{
            assert!(parse_action(token).is_none());
        }
        for a in APPS {assert!(parse_action(&format!("launch:{}",a.id)).is_some());}
    }
    #[test]
    fn detects_portable_and_source_layouts(){
        let tmp=tempfile::tempdir().unwrap();
        let base=tmp.path().canonicalize().unwrap();
        let hub=base.join("Lounge Hub/dist");
        fs::create_dir_all(&hub).unwrap();
        for service in APPS {
            let dist=base.join(service.folder).join("dist");
            fs::create_dir_all(&dist).unwrap();
            let exe=dist.join(service.files.last().unwrap());
            fs::write(&exe,[]).unwrap();
            assert_eq!(locate(&hub,service),Some(exe));
            let bundled=hub.join(service.files[0]);
            fs::write(&bundled,[]).unwrap();
            assert_eq!(locate(&hub,service),Some(bundled));
        }
        assert_eq!(installed(&hub,&base.join("managed")).len(),11);
        assert!(installed(&base.join("Unrelated"),&base.join("managed")).is_empty());
    }
}
