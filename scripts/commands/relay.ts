// `honsha relay`: the line by which another session of the machine takes the person's latest message in this one as
// their word. The person may talk to one session alone, and answer there what another session waits on: this one puts
// in its message to the other the line that the command prints, and the plugin, in the other session, reads in this
// session's transcript that a person wrote that message, after the moment that it answers, and that it names the work
// (`scripts/lib/project.ts`). The command knows its session by the id that the platform sets in the environment of the
// session's shell, `CLAUDE_CODE_SESSION_ID`, and finds its transcript where the hook of a message recorded it
// (`scripts/lib/sessions.ts`). It relays only what the transcript says a person typed, and decides nothing.

import { type Log, projectAt } from "../lib/project.ts";
import { transcriptOfSession } from "../lib/sessions.ts";
import { latestOfPerson, relayLine } from "../lib/transcript.ts";

/** The most of the message's start that is shown. */
const START = 100;

/**
 * The start of a message, as one line of plain text: without the reminders that the platform puts before a message,
 * with no control sign, which would write lines or colours of its own, and cut where it is long.
 */
function startOf(text: string): string {
  const plain = text
    .replaceAll(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " ")
    .replaceAll(/\p{Cc}/gu, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
  return plain.length > START ? `${plain.slice(0, START)}…` : plain;
}

/** `session` is the id that the platform set in the environment, or undefined where it set none. */
export function relay(folder: string, log: Log, session: string | undefined): void {
  const { root } = projectAt(folder);
  if (session === undefined || session === "") {
    throw new Error(
      "the platform does not say which session this command runs in (CLAUDE_CODE_SESSION_ID is not set): " +
        "run it in the shell of the session where the person wrote, or tell them that their word cannot be relayed from it",
    );
  }
  const transcript = transcriptOfSession(root, session);
  if (transcript === null) {
    throw new Error(
      "no message of this session was heard in this project, so its transcript is not known: the hook of a message " +
        "records it, from the next message on",
    );
  }
  const latest = latestOfPerson(transcript);
  if (latest === null) {
    throw new Error("the transcript of this session holds no message that a person typed, or cannot be read");
  }
  log(`The person's latest message in this session, written ${new Date(latest.at).toISOString()}:`);
  log(`  ${startOf(latest.text)}`);
  log("");
  log(
    "Another session takes it as their word where your message to it holds this line as it is, and where the message",
  );
  log("names the work that the other session waits on: its number, or that of the backlog entry that it carries out.");
  log(relayLine(latest.id, transcript));
}
