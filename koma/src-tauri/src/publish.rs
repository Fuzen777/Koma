//! `--quit-for-publish=<pid>`: how `Publish-Portable.ps1` asks a running copy to quit, even from the tray.

const QUIT_FOR_PUBLISH_PREFIX: &str = "--quit-for-publish=";

/// The process ID a launch asks to quit, as written, when it is a publish request at all.
fn quit_target<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().skip(1).find_map(|arg| {
        arg.as_ref()
            .strip_prefix(QUIT_FOR_PUBLISH_PREFIX)
            .map(str::to_owned)
    })
}

/// True for any publish request. Such a launch never opens or focuses a window.
pub fn is_quit_request<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    quit_target(args).is_some()
}

/// True when the publish request names this process.
pub fn is_quit_request_for<I, S>(args: I, process_id: u32) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    quit_target(args).is_some_and(|target| target == process_id.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_named_process_quits() {
        let args = ["Koma.exe", "--quit-for-publish=4242"];
        assert!(is_quit_request(args));
        assert!(is_quit_request_for(args, 4242));
        assert!(!is_quit_request_for(args, 424));
    }

    #[test]
    fn malformed_and_ordinary_launches_never_quit() {
        let malformed = ["Koma.exe", "--quit-for-publish=bad"];
        assert!(is_quit_request(malformed));
        assert!(!is_quit_request_for(malformed, 4242));
        assert!(!is_quit_request(["Koma.exe", "--minimized"]));
        assert!(!is_quit_request(["--quit-for-publish=4242"]));
    }
}
