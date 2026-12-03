import type { Me, PersonInfo } from "@meetsanctum/auth-protocol";
import {
  Button,
  Problem,
  useHomeClock,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import { ChevronRight } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { Avatar, Section } from "../components";
import { settingsTitles } from "../settings-title-words";
import { shellWords } from "../shell-words";
import { AddPerson } from "./add-person";
import { signInOf, usePeople } from "./data";
import { peopleWords } from "./people-words";
import { signInLine } from "./sentences";

// Settings → People: everyone in the household, each with a line on how
// they sign in, opening their own page. Adding a person is the bar's one
// action. A shared tablet sees the same list; on a personal device, its
// person's row says You.

export function PeoplePage(props: {
  // The way back to Settings.
  page: ReactNode;
  live: LiveFeed;
  me?: Me;
  // Opens a person's page; `added` when they were just added here.
  onOpen: (personId: string, added?: boolean) => void;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(peopleWords);
  const { words: titles } = useWords(settingsTitles);
  const { words: shell } = useWords(shellWords);
  const { data, failed, problem, refresh } = usePeople(props.live);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const you = props.me?.client.kind === "personal" ? props.me.person?.id : null;
  const people = data?.people ?? [];

  return (
    <div lang={language} className="contents">
      <Section
        id="settings-people"
        title={titles.people}
        titleLang={language}
        page={props.page}
        hideBody={!data && !failed}
        action={
          <Button
            ref={addButton}
            lang={language}
            onClick={() => setAdding(true)}
          >
            {words.addPerson}
          </Button>
        }
      >
        {data ? (
          <ul className="m-0 -mx-2.5 -my-2 flex list-none flex-col p-0">
            {people.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                you={person.id === you}
                line={signInLine(language, clock, signInOf(data, person.id))}
                onOpen={() => props.onOpen(person.id)}
              />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <Problem title={words.notLoaded}>{problem}</Problem>
            <Button variant="outline" onClick={() => void refresh()}>
              {shell.tryAgain}
            </Button>
          </div>
        )}
      </Section>
      {data && (
        <p className="m-0 shrink-0 px-1 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {people.length <= 1 ? words.addThePeople : words.everyoneHere}
        </p>
      )}
      <AddPerson
        open={adding}
        onOpenChange={setAdding}
        trigger={addButton}
        taken={people.map((person) => person.colour)}
        onAdded={(person) => props.onOpen(person.id, true)}
      />
    </div>
  );
}

function PersonRow(props: {
  person: PersonInfo;
  you: boolean;
  line: string;
  onOpen: () => void;
}) {
  const { person } = props;
  const { words } = useWords(peopleWords);
  return (
    <li>
      <Button
        variant="row"
        size="row"
        type="button"
        onClick={props.onOpen}
        aria-label={(props.you ? words.rowYou : words.row)(
          person.name,
          props.line,
        )}
      >
        <Avatar name={person.name} colour={person.colour} />
        <span className="flex min-w-0 flex-col gap-px leading-tight">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-sm font-medium">{person.name}</span>
            {props.you && (
              <span className="shrink-0 text-[13px] font-medium text-muted-foreground">
                {words.you}
              </span>
            )}
          </span>
          <span className="truncate text-[13px] font-medium text-muted-foreground">
            {props.line}
          </span>
        </span>
        <ChevronRight
          aria-hidden="true"
          className="ms-auto size-4 shrink-0 text-muted-foreground"
        />
      </Button>
    </li>
  );
}
