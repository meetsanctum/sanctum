use std::net::{Ipv4Addr, SocketAddr, UdpSocket};
use std::time::Duration;

use socket2::{Domain, Protocol, Socket, Type};

use super::wire::{GROUP, Lines, local, start};
use crate::announce::Announcement;

#[test]
#[ignore]
fn probe_multicast() {
    let local = local().unwrap();
    println!("user {:?}", std::env::var("USER"));
    let send = |to: Ipv4Addr| {
        let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).unwrap();
        socket.set_multicast_if_v4(&local.subnet.address).unwrap();
        socket.set_multicast_ttl_v4(0).unwrap();
        socket.send_to(&[0; 12], &SocketAddr::from((to, local.port)).into())
    };
    println!("send to the group: {:?}", send(GROUP));
    println!("send to the own address: {:?}", send(local.subnet.address));
    let hear = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, local.port)).unwrap();
    hear.join_multicast_v4(&GROUP, &local.subnet.address)
        .unwrap();
    hear.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    let _ = send(GROUP);
    println!("group heard: {:?}", hear.recv(&mut [0; 100]));
    drop(hear);

    let lines = Lines::default();
    let announcement = Announcement {
        service: "_sanctum-test._tcp".to_string(),
        name: "Sanctum test probe".to_string(),
        host_id: "test-host-0009".to_string(),
        home_id: None,
        claimed: false,
        port: 4990,
    };
    let host = start(&local, Some(announcement), &lines);
    std::thread::sleep(Duration::from_secs(15));
    println!("library state after 15 s: {:?}", host.state());
    println!("library says it is refused: {}", lines.has("refuses"));
    host.stop();
}
