// The reporter of the tests that run in the container of `dev/linux.ts`: the one of the dots, which names at its end each
// test that ran nowhere. A test that is skipped there runs on the machine where its file is one of the machine's own
// (`*.windows.test.ts`); where it is another, nothing runs it, and the run fails.

import { dot, type TestEvent } from "node:test/reporters";

/** Whether the tests of a file run on the machine too. */
const onMachine = (file: string): boolean => file.endsWith(".windows.test.ts");

export default async function* skipped(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const nowhere: string[] = [];
  async function* seen(): AsyncGenerator<TestEvent> {
    for await (const event of events) {
      yield event;
      if (event.type !== "test:pass" || event.data.skip === undefined) continue;
      const { file = "", name, skip } = event.data;
      if (!onMachine(file)) nowhere.push(`skipped in the container, and run nowhere: ${file}, "${name}": ${skip}\n`);
    }
  }
  yield* dot(seen());
  if (nowhere.length === 0) return;
  process.exitCode = 1;
  yield* nowhere;
}
