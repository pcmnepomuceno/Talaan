// The sources are plain scripts (concatenated into one Apps Script file), so run them in a vm
// context and hand tests its globals. Only `var` and function declarations become properties.
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCES = ["config.js", "rules.js", "mime.js", "sync.js"];

export function load() {
  const context = vm.createContext({});
  const urls = SOURCES.map((f) => new URL(`../src/${f}`, import.meta.url)).filter((u) => existsSync(u));
  const code = urls.map((u) => readFileSync(u, "utf8"));
  vm.runInContext(code.join("\n"), context);
  return context;
}

// Objects made in the vm have other prototypes; deepStrictEqual needs local ones.
export const plain = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
