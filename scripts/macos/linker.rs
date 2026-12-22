//! ld64.lld reads a Unix-style response file. Normalize Windows path separators
//! so long Rust link commands keep their directories when LLD unescapes them.
use std::{env, fs, process::Command};

fn main() {
    let mut ld = Command::new(env::var_os("STALKXR_LLD").expect("Missing ld64.lld path"));
    for arg in env::args().skip(1) {
        if let Some(path) = arg.strip_prefix('@') {
            let input = fs::read_to_string(path).unwrap().replace('\\', "/");
            fs::write(path, input).unwrap();
        }
        ld.arg(arg.replace('\\', "/"));
    }
    std::process::exit(ld.status().unwrap().code().unwrap_or(1));
}
