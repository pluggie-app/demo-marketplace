// Opens the lines of panel.yaml that wait for the next version of Panels, marked `#+`.
import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../panel.yaml", import.meta.url);
writeFileSync(file, readFileSync(file, "utf8").replace(/^( *)#\+ /gm, "$1"));
console.log("panel.yaml now has the buttons and reports. Plan it, then apply it.");
