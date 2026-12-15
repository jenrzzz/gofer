import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const gofer = resolve(dirname(fileURLToPath(import.meta.url)), "../bin/gofer");
const plistWith = (bind) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>EnvironmentVariables</key><dict>
<key>GOFER_BIND</key><string>${bind}</string>
</dict></dict></plist>
`;

let home;
let agents;

before(() => {
  home = mkdtempSync(join(tmpdir(), "gofer-install-"));
  agents = join(home, "Library/LaunchAgents");
  mkdirSync(agents, { recursive: true });
});

after(() => rmSync(home, { recursive: true, force: true }));

function dryRunBind(env = {}) {
  const { GOFER_BIND, ...inherited } = process.env;
  const plist = execFileSync(process.execPath, [gofer, "install", "--dry-run"], {
    encoding: "utf8",
    env: { ...inherited, HOME: home, GOFER_HOME: join(home, "gofer"), ...env }
  });
  return plist.match(/<key>GOFER_BIND<\/key><string>(.*?)<\/string>/)[1];
}

test("install defaults to loopback when there is no agent yet", () => {
  rmSync(join(agents, "place.amber.gofer.plist"), { force: true });
  assert.equal(dryRunBind(), "127.0.0.1");
});

test("install keeps the bind the agent already has", () => {
  writeFileSync(join(agents, "place.amber.gofer.plist"), plistWith("127.0.0.1,100.64.0.1"));
  assert.equal(dryRunBind(), "127.0.0.1,100.64.0.1");
});

test("GOFER_BIND overrides the bind the agent already has", () => {
  writeFileSync(join(agents, "place.amber.gofer.plist"), plistWith("127.0.0.1,100.64.0.1"));
  assert.equal(dryRunBind({ GOFER_BIND: "127.0.0.1" }), "127.0.0.1");
});
