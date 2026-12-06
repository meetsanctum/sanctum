import type { Platform } from "@meetsanctum/auth-protocol";
import { Globe, Monitor, Tablet } from "lucide-react";

// The symbol for the kind of device a client is, as approving one and Linked
// Devices draw it: a tablet for a phone or tablet, a globe for a web
// browser, such as a device without the app, a screen for a computer. A
// device says no more than its platform when it signs in, so a laptop and a
// desktop look alike. The kind is said in words beside it or in the row's name, so the
// symbol is hidden from screen readers.
export function DeviceIcon(props: {
  device: { platform: Platform };
  className?: string;
}) {
  const { platform } = props.device;
  const Icon =
    platform === "ios" || platform === "android"
      ? Tablet
      : platform === "web"
        ? Globe
        : Monitor;
  return <Icon aria-hidden="true" className={props.className} />;
}
