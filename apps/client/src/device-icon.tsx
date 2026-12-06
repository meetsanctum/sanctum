import type { ClientTransport, Platform } from "@meetsanctum/auth-protocol";
import { Globe, Monitor, Tablet } from "lucide-react";

// The symbol for the kind of device a client is, as approving one and Linked
// Devices draw it: a panel for a wall display, a tablet for a phone or
// tablet, a globe for a web browser, a screen for a computer. A device says
// no more than its platform when it signs in, so a laptop and a desktop look
// alike. The kind is said in words beside it or in the row's name, so the
// symbol is hidden from screen readers.
export function DeviceIcon(props: {
  device: { platform: Platform; transport: ClientTransport };
  className?: string;
}) {
  const { platform, transport } = props.device;
  if (transport === "display")
    return <WallDisplay className={props.className} />;
  const Icon =
    platform === "ios" || platform === "android"
      ? Tablet
      : platform === "web"
        ? Globe
        : Monitor;
  return <Icon aria-hidden="true" className={props.className} />;
}

// A display on the wall: a landscape panel with its bar at the foot, drawn
// on lucide's grid and stroke so it sits beside the others.
function WallDisplay(props: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={props.className}
      fill="none"
      height="24"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width="24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect height="15" rx="2.5" width="18" x="3" y="4" />
      <path d="M9 15h6" />
    </svg>
  );
}
