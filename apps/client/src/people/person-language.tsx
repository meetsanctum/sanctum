import { languageIds, languages, type Language } from "@meetsanctum/app-sdk";
import type { ChangePerson, PersonInfo } from "@meetsanctum/auth-protocol";
import { NativeSelect, NativeSelectOption, Problem } from "@meetsanctum/ui-sdk";
import { useId, useState } from "react";

import { Section } from "../components";
import { coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import { languageWords as words } from "./words";

// A person's Language card: the language the devices they sign in on show,
// or the home's until they pick another, which follows it as it changes.
// Shared screens and smart speakers keep the home's. Anyone may set it, as
// anyone may change anything else about a person, and it is saved as it is
// picked.

const label = "text-[13px] leading-[18px] font-medium text-muted-foreground";
// The choice that keeps no language of their own.
const home = "home";

const isLanguage = (value: string | null): value is Language =>
  value !== null && (languageIds as string[]).includes(value);

export function PersonLanguage(props: {
  person: PersonInfo;
  // The home's language now, which "Same as the home" names.
  homeLanguage: Language | undefined;
  onSaved: () => Promise<void>;
}) {
  const ids = useId();
  const { person } = props;
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();
  const own = isLanguage(person.language) ? person.language : null;

  const choose = async (value: string) => {
    const language = isLanguage(value) ? value : null;
    if (language === own) return;
    setSaving(true);
    setProblem(undefined);
    try {
      await coreJson<PersonInfo>("/api/people/update", {
        method: "POST",
        json: { id: person.id, language } satisfies ChangePerson,
      });
      await props.onSaved();
    } catch (error) {
      setProblem(problemReason("en", error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section id={`${ids}-language`} title={words.title}>
      <div className="flex flex-col gap-2">
        <NativeSelect
          aria-labelledby={`${ids}-language`}
          aria-describedby={`${ids}-where`}
          className="w-64"
          value={own ?? home}
          disabled={saving}
          onChange={(event) => void choose(event.currentTarget.value)}
        >
          <NativeSelectOption value={home}>
            {words.sameAsHome(
              props.homeLanguage && languages[props.homeLanguage].name,
            )}
          </NativeSelectOption>
          {languageIds.map((language) => (
            <NativeSelectOption key={language} value={language} lang={language}>
              {languages[language].name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <span id={`${ids}-where`} className={label}>
          {words.where(person)}
        </span>
        {problem && <Problem title={words.failed(person)}>{problem}</Problem>}
      </div>
    </Section>
  );
}
