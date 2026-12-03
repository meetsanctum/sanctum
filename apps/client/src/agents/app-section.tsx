import {
  aiAssistantPermission,
  type AiOfferInfo,
  type AppInfo,
} from "@meetsanctum/app-sdk";
import { Button, useWords, type LiveFeed } from "@meetsanctum/ui-sdk";
import { useState } from "react";

import { Section } from "../components";
import { settingsTitles } from "../settings-title-words";
import { agentsWords } from "./agents-words";
import { switchOffer, useAgents, useAiCanUse } from "./data";
import {
  CanUseNote,
  CanUseRow,
  CanUseRows,
  switchProblem,
  useSwitchProblem,
  type SwitchFailure,
} from "./rows";
import { missingWords, offersByGroup, offersOf } from "./sentences";

// An app's part of what AI agents can use, on its settings page under its
// permissions: what AI agents can do in it, then what they can read from
// it, a switch each, every one switching at once. AI agents are optional,
// so it shows only once the home has one. An item that needs one of the
// core's areas while it's off says so, and where to change it.

export function AppCanUseSection(props: {
  app: AppInfo;
  apps: readonly AppInfo[];
  live: LiveFeed;
  // Opens What AI agents can use, where the core's areas are switched.
  onOpenCanUse?: () => void;
}) {
  const { language, words } = useWords(agentsWords);
  const { words: titles } = useWords(settingsTitles);
  const { agents } = useAgents(props.live);
  const { canUse, acceptChange, refresh } = useAiCanUse(props.live);
  const [pending, setPending] = useState<{ id: string; on: boolean }>();
  const offers = offersOf(canUse, props.app.id);
  const [failure, setFailure] = useSwitchProblem<
    SwitchFailure & { title: string }
  >(offers);
  const problem = failure && switchProblem(language, failure.title, failure);
  const hasAgent =
    (agents?.length ?? 0) > 0 ||
    // An assistant app never uses its own offers.
    props.apps.some(
      (app) =>
        app.id !== props.app.id &&
        app.permissions.includes(aiAssistantPermission),
    );
  if (!canUse || !hasAgent || offers.length === 0) return null;

  const change = async (offer: AiOfferInfo, on: boolean) => {
    setPending({ id: offer.id, on });
    setFailure(undefined);
    try {
      acceptChange(await switchOffer(offer.app, offer.id, on));
    } catch (error) {
      setFailure({ id: offer.id, title: offer.title, on, error });
      void refresh();
    } finally {
      setPending(undefined);
    }
  };

  const { actions, information } = offersByGroup(offers);
  const group = (title: string, items: AiOfferInfo[]) =>
    items.length > 0 && (
      <div className="flex flex-col gap-2.5">
        <h3 className="m-0 text-[13px] font-semibold text-muted-foreground">
          {title}
        </h3>
        <CanUseRows>
          {items.map((offer) => {
            const missing = missingWords(language, offer, offers);
            return (
              <CanUseRow
                key={offer.id}
                title={offer.title}
                detail={
                  missing && (
                    <>
                      {missing.text}.{" "}
                      {missing.area && props.onOpenCanUse && (
                        <Button
                          variant="link"
                          size="inline"
                          onClick={props.onOpenCanUse}
                        >
                          {words.changeInSettings}
                        </Button>
                      )}
                    </>
                  )
                }
                on={pending?.id === offer.id ? pending.on : offer.on}
                disabled={pending !== undefined}
                onSwitch={(on) => void change(offer, on)}
              />
            );
          })}
        </CanUseRows>
      </div>
    );

  return (
    <div lang={language} className="contents">
      <Section id="settings-app-ai" title={titles.canUse}>
        {group(words.actions, actions)}
        {group(words.information, information)}
        <CanUseNote problem={problem}>{words.toldWhatsOff}</CanUseNote>
      </Section>
    </div>
  );
}
