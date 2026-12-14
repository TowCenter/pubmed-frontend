import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

export const version = "v2.16-2026-11-19";
export const source = "https://zenodo.org/records/24378467";
const file = ".cache/ror/data.zip";
function valid(path) {
  return (
    existsSync(path) &&
    createHash("md5").update(readFileSync(path)).digest("hex") ===
      "0769f596ca9e8ebf87224a1ad93a7722"
  );
}
export function registry() {
  if (!valid(file)) {
    mkdirSync(".cache/ror", { recursive: true });
    execFileSync("curl", [
      "-fsSL",
      "--retry",
      "3",
      source + "/files/" + version + "-ror-data.zip",
      "-o",
      file + ".part",
    ]);
    if (!valid(file + ".part")) throw Error("ROR checksum mismatch");
    renameSync(file + ".part", file);
  }
  const entry = execFileSync("unzip", ["-Z1", file], { encoding: "utf8" })
    .split("\n")
    .find((s) => s.endsWith(".json") && !s.includes("/"));
  if (!entry) throw Error("Missing ROR JSON");
  return JSON.parse(
    execFileSync("unzip", ["-p", file, entry], { maxBuffer: 512 * 1024 ** 2, encoding: "utf8" }),
  );
}
