// Reruns the official practice checker whenever API source changes.
// Usage: npm run score:watch   (API must be running on :4000)
import { watch } from "node:fs";
import { spawn } from "node:child_process";

let child = null;
let timer;

function run() {
  if (child) return; // previous run still in flight — skip this trigger
  child = spawn("py", ["tools/checker/check_practice.py", "http://localhost:4000"], {
    stdio: "inherit",
  });
  child.on("close", () => {
    child = null;
  });
}

run();
watch("apps/api/src", { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(run, 1500); // let tsx restart settle first
});
console.log("[score:watch] watching apps/api/src — checker reruns on change");
