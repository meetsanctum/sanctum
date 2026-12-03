const failureLimit = "after 5 failures in 10 minutes";

/** Why an app stopped trying to start. */
export const givenUpWords = {
  standalone: `Stopped ${failureLimit}`,
  inline: `stopped ${failureLimit}`,
};
