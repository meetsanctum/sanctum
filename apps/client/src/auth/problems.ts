import type { Language } from "@meetsanctum/app-sdk";
import {
  isUsername,
  normaliseUsername,
  passwordProblem,
} from "@meetsanctum/auth-protocol";

import { CoreError } from "../core-fetch";
import { SignInError } from "./device";
import { authWords } from "./words";

// What to tell a person, in the language given, when claiming or signing in
// did not work.
export function problemText(language: Language, error: unknown): string {
  const words = authWords[language].problems;
  if (error instanceof SignInError) {
    switch (error.code) {
      case "wrong_username_or_password":
        return words.wrongPassword;
      case "unconfirmed":
        return words.unconfirmed;
      case "another_host":
        return words.anotherHost;
      case "unchecked":
        return words.unchecked;
    }
  }
  if (error instanceof CoreError) {
    switch (error.code) {
      case "sign_in_failed":
      case "expired":
        return words.tookTooLong;
      case "channel_mismatch":
        return words.listening;
      case "too_many_attempts":
        return words.tooMany;
      case "busy":
      case "host_starting":
        return words.busy;
      case "claimed":
        return words.claimed;
      case "pairing_outdated":
        return words.pairingOutdated;
      case "invalid_request":
        return words.checkDetails;
    }
    return words.coreProblem;
  }
  return words.cantReach;
}

export type CredentialProblem = {
  field?: "username" | "password";
  text: string;
};

// A new username and password, as Set up and Welcome take them.
export function credentialProblem(
  language: Language,
  username: string,
  password: string,
): CredentialProblem | undefined {
  if (!isUsername(normaliseUsername(username))) {
    return {
      field: "username",
      text: authWords[language].problems.username,
    };
  }
  return newPasswordProblem(language, password);
}

// A new password, as Set up, Welcome and Change password take it: once,
// with a way to show it, so it is checked by reading it rather than typed
// twice.
export function newPasswordProblem(
  language: Language,
  password: string,
): (CredentialProblem & { field: "password" }) | undefined {
  const tooWeak = passwordProblem(password);
  if (tooWeak) {
    const words = authWords[language].problems;
    return {
      field: "password",
      text:
        tooWeak === "too_short"
          ? words.passwordTooShort
          : words.passwordTooLong,
    };
  }
}
