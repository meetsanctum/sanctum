// A box cuts a line at 8 KB and ends after 1,000 of them in ten seconds.
const lineLength = 4_000;

/** Logs the answers, some to a line, and that it is done. */
export async function logAll(answers: Iterable<string>) {
  let line: string[] = [];
  const log = async () => {
    console.log(JSON.stringify(line));
    line = [];
    // The box may work for two seconds without a pause.
    await new Promise((done) => setTimeout(done, 0));
  };
  for (const answer of answers) {
    line.push(answer);
    if (line.join().length > lineLength) await log();
  }
  await log();
  console.log("done");
}
