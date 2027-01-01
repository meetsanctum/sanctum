//! What differs between the systems Sanctum runs on. Only this crate asks
//! which system it is on.

#![allow(unsafe_code)]

#[cfg(feature = "box-engine")]
pub mod box_engine;
pub mod clock;
pub mod data_folder;
pub mod database_lock;
pub mod host;
pub mod network;
pub mod no_links;
pub mod open_files;
pub mod program;
pub mod socket;
pub mod stop;
pub mod tcp;
#[cfg(feature = "test-support")]
pub mod test_support;

#[cfg_attr(unix, path = "unix/mod.rs")]
#[cfg_attr(windows, path = "windows/mod.rs")]
mod sys;
