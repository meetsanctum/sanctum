//! `sanctum run`: the manager in the foreground, until it is asked to stop.

use std::ffi::OsString;
use std::io;
use std::path::PathBuf;
use std::process::ExitCode;

use sanctum_home_network::{PORT, SERVICE, is_service_type};
use sanctum_manager::{AppEvent, Manager, Network, Settings, Timing, is_home, tell, vital};
use sanctum_platform::{data_folder, stop};

const USAGE: &str = "\
Usage: sanctum run --node <program> --core <file> [options]

  --node <program>       the Node program that runs the core
  --core <file>          the core's built entry file
  --data <folder>        the data folder [this user's own for Sanctum]
  --box <program>        the program apps run in [sanctum-box beside this one]
  --apps <folder>        built apps this home can run, a folder for each
  --kit <folder>         the built modules apps' pages import
  --port <port>          the core's port [4100]
  --speaker-port <port>  where smart speakers fetch announcements [4180]
  --this-computer-only   the core serves this computer alone, on 127.0.0.1,
                         and the home isn't announced
  --plain-http           the core serves plain HTTP, without a certificate,
                         and this computer alone
  --no-discovery         look for no devices on the home's network and
                         announce nothing there
  --announce-as <type>   announce the home under this service type, for a
                         test, also with --this-computer-only

The core serves the home's network over HTTPS, with a certificate this program
signs, and the home is announced there, so that apps on other devices find it.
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
    let (mut apps, mut kit) = (None, None);
    let (mut port, mut speaker_port) = (None, None);
    let (mut plain_http, mut this_computer_only) = (false, false);
    let (mut discovery, mut announce_as) = (true, None);
    while let Some(argument) = arguments.next() {
        let name = argument.to_string_lossy().into_owned();
        match name.as_str() {
            "--plain-http" => {
                plain_http = true;
                this_computer_only = true;
                continue;
            }
            "--this-computer-only" => {
                this_computer_only = true;
                continue;
            }
            "--no-discovery" => {
                discovery = false;
                continue;
            }
            _ => {}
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
            "--apps" => apps = Some(path(value()?)?),
            "--kit" => kit = Some(path(value()?)?),
            "--port" => port = Some(number(value()?)?),
            "--speaker-port" => speaker_port = Some(number(value()?)?),
            "--announce-as" => {
                let service = value()?.to_string_lossy().into_owned();
                if !is_service_type(&service) {
                    return Err(format!("{name} needs a service type, as {SERVICE} is"));
                }
                announce_as = Some(service);
            }
            _ => return Err(format!("{name} isn't an option")),
        }
    }
    if !discovery && announce_as.is_some() {
        return Err("--announce-as and --no-discovery rule each other out".into());
    }
    let network = discovery.then(|| Network {
        // Nothing on the network reaches a core that answers this computer
        // alone.
        announce: announce_as.or_else(|| (!this_computer_only).then(|| SERVICE.into())),
        port: PORT,
    });
    Ok(Settings {
        data: match data {
            Some(data) => data,
            None => data_folder::default_path().map_err(|error| error.to_string())?,
        },
        node: node.ok_or("--node is needed")?,
        core: core.ok_or("--core is needed")?,
        box_program: box_program.map_or_else(beside, Ok)?,
        apps,
        kit,
        is_home,
        port,
        speaker_port,
        plain_http,
        this_computer_only,
        network,
        timing: Timing::default(),
    })
}

/// `sanctum-box` in this program's folder.
fn beside() -> Result<PathBuf, String> {
    let this = std::env::current_exe().map_err(|error| error.to_string())?;
    Ok(this.with_file_name(format!("sanctum-box{}", std::env::consts::EXE_SUFFIX)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_network_options_set_what_is_found_and_announced() {
        const TEST_SERVICE: &str = "_sanctum-test._tcp";
        // Whether it serves plain HTTP and this computer alone, whether it
        // looks for devices, and what it announces.
        for (options, serves, discovery, announce) in [
            (&[][..], (false, false), true, Some(SERVICE)),
            (&["--this-computer-only"][..], (false, true), true, None),
            (&["--plain-http"][..], (true, true), true, None),
            (
                &["--plain-http", "--announce-as", TEST_SERVICE][..],
                (true, true),
                true,
                Some(TEST_SERVICE),
            ),
            (
                &["--this-computer-only", "--announce-as", TEST_SERVICE][..],
                (false, true),
                true,
                Some(TEST_SERVICE),
            ),
            (&["--no-discovery"][..], (false, false), false, None),
        ] {
            let arguments = ["--node", "node", "--core", "core", "--data", "data"]
                .into_iter()
                .chain(options.iter().copied())
                .map(OsString::from);

            let settings = settings(arguments).unwrap();

            assert_eq!(
                (settings.plain_http, settings.this_computer_only),
                serves,
                "{options:?}"
            );
            assert_eq!(settings.network.is_some(), discovery, "{options:?}");
            if let Some(network) = settings.network {
                assert_eq!(network.port, PORT, "{options:?}");
                assert_eq!(network.announce.as_deref(), announce, "{options:?}");
            }
        }
    }
}
