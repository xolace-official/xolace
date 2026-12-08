// Writes each Flux body's volume, built ahead of time (see built-volume.ts). Run after changing
// an outline or its eyes; built-volume.test.ts fails while a file is stale.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderBuilt } from "../src/components/xolace-face/volume/built-volume";
import { BODY_NAMES } from "../src/components/xolace-face/volume/companions";

const dir = join(
	import.meta.dirname,
	"../src/components/xolace-face/volume/built"
);
for (const body of BODY_NAMES) {
	writeFileSync(join(dir, `${body}.generated.json`), renderBuilt(body));
}
process.stdout.write(`gen-flux-volumes: wrote ${BODY_NAMES.length} bodies.\n`);
