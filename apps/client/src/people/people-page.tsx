import type { Language } from "@meetsanctum/app-sdk";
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

import { productName } from "../brand";
import { Avatar, Section } from "../components";
import { AddPerson } from "./add-person";
import { signInOf, usePeople } from "./data";
import { signInLine } from "./words";

const words = { en: { signInLine } };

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
  const { language, words: copy } = useWords(words);
  const { data, failed, problem, refresh } = usePeople(props.live);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const you = props.me?.client.kind === "personal" ? props.me.person?.id : null;
  const people = data?.people ?? [];

  return (
    <>
      <Section
        id="settings-people"
        title="People"
        page={props.page}
        hideBody={!data && !failed}
        action={
          <Button ref={addButton} onClick={() => setAdding(true)}>
            Add a person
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
                line={copy.signInLine(clock, signInOf(data, person.id))}
                language={language}
                onOpen={() => props.onOpen(person.id)}
              />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-start gap-2">
            <Problem title="People didn't load">{problem}</Problem>
            <Button variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        )}
      </Section>
      {data && (
        <p className="m-0 shrink-0 px-1 text-[13px] leading-[18px] font-medium text-muted-foreground">
          {people.length <= 1
            ? "Add the people who live here."
            : `Everyone who lives here. People who sign in can use ${productName} on their own phone or computer.`}
        </p>
      )}
      <AddPerson
        open={adding}
        onOpenChange={setAdding}
        trigger={addButton}
        taken={people.map((person) => person.colour)}
        onAdded={(person) => props.onOpen(person.id, true)}
      />
    </>
  );
}

function PersonRow(props: {
  person: PersonInfo;
  you: boolean;
  line: string;
  language: Language;
  onOpen: () => void;
}) {
  const { person } = props;
  return (
    <li>
      <Button
        variant="row"
        size="row"
        type="button"
        onClick={props.onOpen}
        aria-label={`${person.name}${props.you ? ", you" : ""}: ${props.line}`}
      >
        <Avatar name={person.name} colour={person.colour} />
        <span className="flex min-w-0 flex-col gap-px leading-tight">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-sm font-medium">{person.name}</span>
            {props.you && (
              <span className="shrink-0 text-[13px] font-medium text-muted-foreground">
                You
              </span>
            )}
          </span>
          <span
            className="truncate text-[13px] font-medium text-muted-foreground"
            lang={props.language}
          >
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
