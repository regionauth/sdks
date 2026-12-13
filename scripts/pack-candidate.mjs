import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const out = mkdtempSync(join(tmpdir(), "regionauth-pack-"));

function pack(packageDir) {
  execFileSync("pnpm", ["pack", "--pack-destination", out], {
    cwd: join(root, packageDir),
    stdio: "inherit",
  });
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function manifest(tarball) {
  const json = execFileSync("tar", ["-xOf", tarball, "package/package.json"], {
    encoding: "utf8",
  });
  return JSON.parse(json);
}

function members(tarball) {
  return execFileSync("tar", ["-tf", tarball], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

try {
  pack("packages/nextjs");
  pack("packages/better-auth");

  const files = readdirSync(out).filter((name) => name.endsWith(".tgz")).sort();
  if (files.length !== 2) {
    throw new Error(`expected 2 tarballs, found ${files.join(", ")}`);
  }

  for (const name of files) {
    const tarball = join(out, name);
    const pkg = manifest(tarball);
    const listed = members(tarball);
    const required = ["package/dist/index.js", "package/README.md", "package/LICENSE"];
    for (const entry of required) {
      if (!listed.includes(entry)) {
        throw new Error(`${name} is missing ${entry}`);
      }
    }
    if (pkg.version !== "0.2.1") {
      throw new Error(`${pkg.name} version is ${pkg.version}, expected 0.2.1`);
    }
    if (pkg.private === true) {
      throw new Error(`${pkg.name} is marked private`);
    }
    const dependency = pkg.dependencies?.["@regionauth/nextjs"];
    if (typeof dependency === "string" && dependency.includes("workspace:")) {
      throw new Error(`${pkg.name} still depends on ${dependency}`);
    }
    if (pkg.name === "@regionauth/better-auth" && dependency !== "^0.2.1") {
      throw new Error(`better-auth dependency is ${dependency}, expected ^0.2.1`);
    }
    console.log(`${pkg.name}@${pkg.version} ${sha256(tarball)} ${name}`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
