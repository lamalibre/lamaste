//! Process hardening. `early` runs first thing; `sandbox` once the trust store and identity are
//! loaded and before the connection is made.

/// How the filesystem and network sandbox was applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sandbox {
    /// Landlock enforces every right the helper's confinement rests on.
    Full,
    /// Landlock enforces some of them (an older kernel ABI: before 7.1).
    Partial,
    /// Landlock is not available.
    None,
    /// The platform has no Landlock (macOS).
    Unsupported,
}

impl Sandbox {
    pub fn as_str(self) -> &'static str {
        match self {
            Sandbox::Full => "full",
            Sandbox::Partial => "partial",
            Sandbox::None => "none",
            Sandbox::Unsupported => "unsupported",
        }
    }
}

/// No core file, no same-uid ptrace (Linux), no new privileges, and exit when the parent does.
pub fn early() {
    // SAFETY: setrlimit with a valid, fully initialised struct.
    unsafe {
        let none = libc::rlimit { rlim_cur: 0, rlim_max: 0 };
        libc::setrlimit(libc::RLIMIT_CORE, &none);
    }
    platform::early();
}

/// Denies every filesystem access, every TCP connect except to `port`, every bind, and (where the
/// kernel scopes them) signals and abstract sockets outside the process.
pub fn sandbox(port: u16) -> Sandbox {
    platform::sandbox(port)
}

#[cfg(target_os = "linux")]
mod platform {
    use super::Sandbox;
    use landlock::{
        ABI, Access, AccessFs, AccessNet, NetPort, Ruleset, RulesetAttr, RulesetCreatedAttr, RulesetStatus, Scope,
    };

    pub fn early() {
        // SAFETY: prctl and getppid with constant arguments.
        unsafe {
            libc::prctl(libc::PR_SET_DUMPABLE, 0, 0, 0, 0);
            libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
            let parent = libc::getppid();
            libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL, 0, 0, 0);
            // The parent may have died before the signal was armed: we were then reparented. A
            // parent that is PID 1 is not taken as dead — the caller may be a container's init.
            if libc::getppid() != parent {
                libc::_exit(1);
            }
        }
    }

    /// The rights the helper's confinement rests on, each handled and none granted but the one
    /// connect: every filesystem right through ABI 9 (7.1), whose `ResolveUnix` keeps a confined
    /// helper, root's included, from connecting to a pathname socket such as systemd's; TCP bind
    /// and connect (ABI 4); and the signal and abstract-socket scopes (ABI 6). `full` means the
    /// kernel enforces all of them. ABI 10's UDP rights are not among them: the helper may already
    /// connect over TCP to its port on any address, so they would confine nothing more.
    pub fn sandbox(port: u16) -> Sandbox {
        let result = Ruleset::default()
            .handle_access(AccessFs::from_all(ABI::V9))
            .and_then(|r| r.handle_access(AccessNet::BindTcp | AccessNet::ConnectTcp))
            .and_then(|r| r.scope(Scope::from_all(ABI::V6)))
            .and_then(|r| r.create())
            .and_then(|r| {
                if port == 0 { Ok(r) } else { r.add_rule(NetPort::new(port, AccessNet::ConnectTcp)) }
            })
            .and_then(|r| r.restrict_self());
        match result {
            Ok(status) => match status.ruleset {
                RulesetStatus::FullyEnforced => Sandbox::Full,
                RulesetStatus::PartiallyEnforced => Sandbox::Partial,
                RulesetStatus::NotEnforced => Sandbox::None,
            },
            Err(_) => Sandbox::None,
        }
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::Sandbox;

    pub fn early() {
        // SAFETY: plain libc calls; the thread only waits on the kqueue and exits.
        unsafe {
            // A parent that is PID 1 is not taken as dead (launchd may be the real parent); one that
            // dies before the watch is armed fails it with ESRCH, or reparents us, checked below.
            let parent = libc::getppid();
            let queue = libc::kqueue();
            if queue < 0 {
                return;
            }
            let change = libc::kevent {
                ident: parent as libc::uintptr_t,
                filter: libc::EVFILT_PROC,
                flags: libc::EV_ADD | libc::EV_ONESHOT,
                fflags: libc::NOTE_EXIT,
                data: 0,
                udata: std::ptr::null_mut(),
            };
            if libc::kevent(queue, &change, 1, std::ptr::null_mut(), 0, std::ptr::null()) < 0 {
                // ESRCH: the parent is already gone.
                libc::_exit(1);
            }
            if libc::getppid() != parent {
                libc::_exit(1);
            }
            std::thread::spawn(move || {
                let mut event: libc::kevent = std::mem::zeroed();
                loop {
                    let n = libc::kevent(queue, std::ptr::null(), 0, &mut event, 1, std::ptr::null());
                    if n > 0 {
                        libc::_exit(1);
                    }
                    if n < 0 && *libc::__error() != libc::EINTR {
                        return;
                    }
                }
            });
        }
    }

    pub fn sandbox(_port: u16) -> Sandbox {
        Sandbox::Unsupported
    }
}
