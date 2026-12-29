//! `koma`, the command people and agents type: runs `Koma-CLI.exe` from its own folder.
//!
//! It is a program rather than a script because Git Bash and MCP clients can't start a `.cmd` by its short name, and a
//! script would mangle arguments that hold several lines. It also keeps the older MCP settings that name `koma.exe`.

use std::env;
use std::ffi::OsString;
use std::io;
use std::path::PathBuf;
use std::process::{self, Command, ExitStatus};

use koma_core::cli_path::CLI_PROGRAM;

fn main() {
    let program = match env::current_exe() {
        Ok(launcher) => launcher.with_file_name(CLI_PROGRAM),
        Err(_) => PathBuf::from(CLI_PROGRAM),
    };
    match run(&program, env::args_os().skip(1)) {
        Ok(status) => process::exit(status.code().unwrap_or(1)),
        Err(error) => {
            eprintln!("Couldn't start {}: {error}", program.display());
            process::exit(1);
        }
    }
}

/// Runs `program` on this process's own input and output until it ends.
fn run(program: &PathBuf, args: impl Iterator<Item = OsString>) -> io::Result<ExitStatus> {
    #[cfg(windows)]
    let job = windows::prepare();
    let mut child = Command::new(program).args(args).spawn()?;
    #[cfg(windows)]
    windows::end_with_launcher(&job, &child);
    child.wait()
}

#[cfg(windows)]
mod windows {
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;
    use std::ptr;

    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::Console::SetConsoleCtrlHandler;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectExtendedLimitInformation, SetInformationJobObject,
    };

    /// Never closed by hand: Windows closes it with the launcher, which ends the command line in it.
    pub struct Job(HANDLE);

    /// Ctrl+C reaches the command line too, which decides what to do. The launcher only waits for it.
    unsafe extern "system" fn leave_to_command_line(_event: u32) -> i32 {
        1
    }

    /// A job that ends the command line when an agent ends the launcher, but not what the command line itself starts.
    pub fn prepare() -> Job {
        // SAFETY: `limits` is a plain structure that outlives the call, whose size is the one given, and a missing job is
        // passed on as a null handle that the later calls refuse.
        unsafe {
            SetConsoleCtrlHandler(Some(leave_to_command_line), 1);
            let job = CreateJobObjectW(ptr::null(), ptr::null());
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags =
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            Job(job)
        }
    }

    pub fn end_with_launcher(job: &Job, child: &Child) {
        // SAFETY: the child's handle is valid while `child` is borrowed.
        unsafe {
            AssignProcessToJobObject(job.0, child.as_raw_handle());
        }
    }
}
