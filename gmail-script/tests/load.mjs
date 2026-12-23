// The sources are plain scripts (concatenated into one Apps Script file), so run the build in a vm
// context and hand tests its globals. Only `var` and function declarations become properties.
import vm from "node:vm";
import { build } from "../build.mjs";

export function load(globals = {}) {
  const context = vm.createContext(globals);
  vm.runInContext(build(), context);
  return context;
}

// Objects made in the vm have other prototypes; deepStrictEqual needs local ones.
export const plain = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
