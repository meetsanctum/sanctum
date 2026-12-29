//! What differs between the systems Sanctum runs on. Only this crate asks
//! which system it is on.

#![allow(unsafe_code)]

pub mod data_folder;
pub mod network;
pub mod program;
pub mod socket;

#[cfg_attr(unix, path = "unix/mod.rs")]
#[cfg_attr(windows, path = "windows/mod.rs")]
mod sys;
