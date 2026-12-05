import {
  replyTextMaxLength,
  type RequestReply,
  type SpeechLanguage,
} from "@meetsanctum/app-sdk";

/** The reply as heard or remembered, with the choices in screen order. */
export function replyWithChoices(
  { text, ask }: RequestReply,
  language: SpeechLanguage,
): string {
  if (!ask) return text;
  const options = ask.options.map(({ label, detail }) =>
    detail ? `${label} (${detail})` : label,
  );
  const choices = new Intl.ListFormat(language, {
    type: ask.several ? "conjunction" : "disjunction",
  }).format(options);
  const suffix = ` ${choices}.`;
  const question =
    text.length + suffix.length <= replyTextMaxLength ? text : ask.question;
  return question + suffix;
}
