// The reporter of the dots for the container of `dev/linux.ts`, which also names each test that ran nowhere, and fails
// the run. A test that is skipped there runs on the machine where its file is one of `*.windows.test.ts`.

import { dot, type TestEvent } from "node:test/reporters";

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
