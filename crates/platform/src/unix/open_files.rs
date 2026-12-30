use std::io;

/// Raises the soft limit, up to the hard one. That may say unlimited where the
/// system has a limit per process below it: macOS takes any number and still
/// opens no more files than that. So this asks for no more than is needed.
pub fn allow(needed: u32) -> io::Result<()> {
    let needed = libc::rlim_t::from(needed);
    let mut limit = libc::rlimit {
        rlim_cur: 0,
        rlim_max: 0,
    };
    // SAFETY: the pointer is to a limit of ours, which the call fills in.
    if unsafe { libc::getrlimit(libc::RLIMIT_NOFILE, &mut limit) } != 0 {
        return Err(io::Error::last_os_error());
    }
    if limit.rlim_cur >= needed {
        return Ok(());
    }
    limit.rlim_cur = needed.min(limit.rlim_max);
    // SAFETY: the pointer is to a limit of ours, which the call reads.
    if unsafe { libc::setrlimit(libc::RLIMIT_NOFILE, &limit) } != 0 {
        return Err(io::Error::last_os_error());
    }
    if limit.rlim_cur < needed {
        let allowed = limit.rlim_cur;
        let error = format!("the system allows {allowed} open files of {needed}");
        return Err(io::Error::other(error));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs::File;
    use std::process::Command;

    use super::*;

    /// How many more files this process can open, up to `most`.
    fn room(most: usize) -> usize {
        let open: Vec<_> = (0..most)
            .map_while(|_| File::open("/dev/null").ok())
            .collect();
        open.len()
    }

    /// Runs in a process of its own, with limits of its own.
    #[test]
    fn in_a_process_with_few_open_files() {
        if std::env::var_os("FEW_OPEN_FILES").is_none() {
            return;
        }
        assert!(room(300) < 100);
        allow(50).unwrap();
        // It didn't lower the limit.
        assert!((50..100).contains(&room(300)));
        allow(200).unwrap();
        assert!((150..200).contains(&room(300)));
        let error = allow(1_000).unwrap_err().to_string();
        assert_eq!(error, "the system allows 250 open files of 1000");
        assert!((200..250).contains(&room(300)));
    }

    #[test]
    fn the_limit_is_raised_as_far_as_needed_and_allowed() {
        let limits = "ulimit -S -n 100 && ulimit -H -n 250 && exec \"$0\" \"$@\"";
        let name = "sys::open_files::tests::in_a_process_with_few_open_files";
        let output = Command::new("/bin/sh")
            .args(["-c", limits])
            .arg(std::env::current_exe().unwrap())
            .args(["--exact", name])
            .env("FEW_OPEN_FILES", "1")
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&output.stdout);
        assert!(output.status.success(), "{said}");
        assert!(said.contains("1 passed"), "{said}");
    }
}
