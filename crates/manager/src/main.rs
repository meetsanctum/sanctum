//! `sanctum run`: the manager in the foreground, until it is asked to stop.

use std::ffi::OsString;
use std::io;
use std::path::PathBuf;
use std::process::ExitCode;

use sanctum_manager::{AppEvent, Manager, Settings, Timing, tell, vital};
use sanctum_platform::{data_folder, stop};

const USAGE: &str = "\
Usage: sanctum run --node <program> --core <file> [options]

  --node <program>       the Node program that runs the core
  --core <file>          the core's built entry file
  --data <folder>        the data folder [this user's own for Sanctum]
  --box <program>        the program apps run in [sanctum-box beside this one]
  --port <port>          the core's port [4100]
  --speaker-port <port>  where smart speakers fetch announcements [4180]
  --plain-http           the core serves plain HTTP, without a certificate

The core serves this computer alone, on 127.0.0.1: over HTTPS, with a
certificate this program signs, unless --plain-http is given.
";

fn main() -> ExitCode {
    let mut arguments = std::env::args_os().skip(1);
    if arguments.next().is_none_or(|command| command != "run") {
        eprint!("{USAGE}");
        return ExitCode::from(2);
    }
    let settings = match settings(arguments) {
        Ok(settings) => settings,
        Err(error) => {
            eprint!("sanctum: {error}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    match run(&settings) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("sanctum: {error}");
            ExitCode::FAILURE
        }
    }
}

fn run(settings: &Settings) -> io::Result<()> {
    // Before anything starts, so that a request meanwhile is not lost.
    let mut requests = stop::listen()?;
    let manager = Manager::new(settings)?;
    let handle = manager.handle();
    vital("stop", move || {
        while requests.wait().is_ok() {
            handle.stop();
        }
    })?;
    manager.run(|event| match event {
        AppEvent::Started { id } => tell(format_args!("{id} started")),
        AppEvent::Ended { id, code, reason } => {
            // Before the reason, which may run over several lines.
            let code = code.map_or(String::new(), |code| format!(" with exit code {code}"));
            tell(format_args!("{id} ended{code}: {reason}"));
        }
    });
    Ok(())
}

fn settings(mut arguments: impl Iterator<Item = OsString>) -> Result<Settings, String> {
    let (mut data, mut node, mut core, mut box_program) = (None, None, None, None);
    let (mut port, mut speaker_port, mut plain_http) = (None, None, false);
    while let Some(argument) = arguments.next() {
        let name = argument.to_string_lossy().into_owned();
        if name == "--plain-http" {
            plain_http = true;
            continue;
        }
        let mut value = || arguments.next().ok_or(format!("{name} needs a value"));
        let path = |value: OsString| std::path::absolute(value).map_err(|error| error.to_string());
        let number = |value: OsString| {
            value
                .to_str()
                .and_then(|value| value.parse::<u16>().ok())
                .filter(|&port| port > 0)
                .ok_or(format!("{name} needs a port"))
        };
        match name.as_str() {
            "--data" => data = Some(path(value()?)?),
            "--node" => node = Some(path(value()?)?),
            "--core" => core = Some(path(value()?)?),
            "--box" => box_program = Some(path(value()?)?),
            "--port" => port = Some(number(value()?)?),
            "--speaker-port" => speaker_port = Some(number(value()?)?),
            _ => return Err(format!("{name} isn't an option")),
        }
    }
    Ok(Settings {
        data: match data {
            Some(data) => data,
            None => data_folder::default_path().map_err(|error| error.to_string())?,
        },
        node: node.ok_or("--node is needed")?,
        core: core.ok_or("--core is needed")?,
        box_program: box_program.map_or_else(beside, Ok)?,
        port,
        speaker_port,
        plain_http,
        timing: Timing::default(),
    })
}

/// `sanctum-box` in this program's folder.
fn beside() -> Result<PathBuf, String> {
    let this = std::env::current_exe().map_err(|error| error.to_string())?;
    Ok(this.with_file_name(format!("sanctum-box{}", std::env::consts::EXE_SUFFIX)))
}
