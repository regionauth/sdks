import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const root = new URL("..", import.meta.url).pathname;
const example = join(root, "examples/better-auth-reference");
const packDir = mkdtempSync(join(tmpdir(), "regionauth-reference-pack-"));

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: "inherit" });
}

async function waitFor(url) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 404) return;
    } catch {
      await delay(200);
    }
  }
  throw new Error(`timed out waiting for ${url}`);
}

const children = [];
function start(script) {
  const child = spawn(process.execPath, [script], {
    cwd: example,
    stdio: "inherit",
  });
  children.push(child);
  return child;
}

try {
  run("pnpm", ["pack", "--pack-destination", packDir], join(root, "packages/nextjs"));
  run("pnpm", ["pack", "--pack-destination", packDir], join(root, "packages/better-auth"));
  run("npm", ["init", "-y"], example);
  run(
    "npm",
    [
      "install",
      join(packDir, "regionauth-nextjs-0.2.2.tgz"),
      join(packDir, "regionauth-better-auth-0.2.2.tgz"),
      "better-auth@1.7.28",
    ],
    example,
  );

  start("mock-regionauth.mjs");
  start("server.mjs");
  await waitFor("http://127.0.0.1:4011/");
  await waitFor("http://127.0.0.1:3014/session");
  run(process.execPath, ["verify.mjs"], example);
} finally {
  for (const child of children) child.kill("SIGTERM");
  rmSync(packDir, { recursive: true, force: true });
  rmSync(join(example, "node_modules"), { recursive: true, force: true });
  rmSync(join(example, "package.json"), { force: true });
  rmSync(join(example, "package-lock.json"), { force: true });
}
