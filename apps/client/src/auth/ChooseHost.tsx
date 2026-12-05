import { useWords } from "@meetsanctum/ui-sdk";
import { CircleCheck, House, Plus, Wifi } from "lucide-react";
import { useEffect, useState } from "react";

import { productName } from "../brand";
import { coreBaseUrl } from "../core-url";
import { getShell, type FoundHost } from "../shell";
import { shellWords } from "../shell-words";
import { hostStatus } from "./device";
import { Sheet, SheetRow, SheetRowsLoading, SheetStatus } from "./sheet";
import { authWords } from "./words";

// The hosts on the home network. Nobody types an address: the shell browses
// for them, and a plain browser in development uses the core it was pointed
// at.
function useHosts() {
  const [hosts, setHosts] = useState<FoundHost[]>([]);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearched(true), 6_000);
    const discovery = getShell().discovery;
    if (discovery) {
      const stop = discovery.watch(setHosts);
      return () => {
        stop();
        window.clearTimeout(timer);
      };
    }
    // Without discovery, the one core is asked again every few seconds
    // until it answers, so "Still looking…" is true here too.
    const controller = new AbortController();
    let retry: number | undefined;
    const url = coreBaseUrl();
    const ask = () => {
      hostStatus(url, controller.signal)
        .then((status) => {
          setHosts([
            {
              id: status.hostId,
              homeId: status.homeId,
              name: productName,
              claimed: status.claimed,
              url,
              ...(status.display && { display: true }),
            },
          ]);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setSearched(true);
          retry = window.setTimeout(ask, 5_000);
        });
    };
    ask();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
      window.clearTimeout(timer);
    };
  }, []);

  return { hosts, searched };
}

// The address shows where two new homes, or two set-up homes with the same
// name, need to be told apart.
function detailOf(
  words: { readyToSetUp: string; readyToSetUpAt: (address: string) => string },
  host: FoundHost,
  hosts: readonly FoundHost[],
) {
  const namesake = hosts.some(
    (other) =>
      other !== host &&
      other.claimed === host.claimed &&
      (!host.claimed || other.name === host.name),
  );
  const address = namesake ? new URL(host.url).hostname : undefined;
  if (!host.claimed) {
    return address ? words.readyToSetUpAt(address) : words.readyToSetUp;
  }
  return address;
}

export function ChooseHost(props: {
  notice?: "removed";
  onChoose: (host: FoundHost) => void;
}) {
  const { hosts, searched } = useHosts();
  // A wall display has only its one core to choose, and nothing to ask.
  const display = hosts.length === 1 && hosts[0]!.display ? hosts[0]! : null;
  const { onChoose } = props;
  useEffect(() => {
    if (display) onChoose(display);
  }, [display, onChoose]);
  const shell = useWords(shellWords);
  const { words } = useWords(authWords);
  const notice = props.notice === "removed" && (
    <p
      role="status"
      lang={shell.language}
      className="-mt-2 mb-0 text-center text-[15px] leading-[21px] text-balance"
    >
      {shell.words.removed}
    </p>
  );

  // Nothing to show for the moment before it moves on to the code.
  if (display) return null;

  if (hosts.length === 0 && searched) {
    return (
      <Sheet glyph={Wifi} title={words.noHomeYet} subtitle={words.showsUpSoon}>
        {notice}
        {/* What to check while nothing answers: things people can see and
            change, not in any order. */}
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {Object.values(words.checks).map((check) => (
            <li
              key={check}
              className="flex items-start gap-3 text-[15px] leading-[21px]"
            >
              <CircleCheck
                aria-hidden="true"
                className="mt-px size-5 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
              />
              {check}
            </li>
          ))}
        </ul>
        <SheetStatus>{words.stillLooking}</SheetStatus>
      </Sheet>
    );
  }

  return (
    <Sheet glyph={House} title={words.chooseHome} subtitle={words.homesHere}>
      {notice}
      {hosts.length > 0 ? (
        <>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {hosts.map((host) => (
              <li key={host.id}>
                <SheetRow
                  icon={host.claimed ? House : Plus}
                  name={host.claimed ? host.name : words.newHome}
                  detail={detailOf(words, host, hosts)}
                  onClick={() => props.onChoose(host)}
                />
              </li>
            ))}
          </ul>
          <p className="m-0 text-center text-[13px] leading-[18px] text-balance text-muted-foreground">
            {words.notSeen}
          </p>
        </>
      ) : (
        <>
          <SheetRowsLoading />
          <SheetStatus>{words.lookingForHomes}</SheetStatus>
        </>
      )}
    </Sheet>
  );
}
