import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderBuilt } from "./built-volume";
import { BODY_NAMES } from "./companions";

const BUILD_MS = 30_000;

describe("generated volumes", () => {
	it.each(BODY_NAMES)(
		"%s matches the engine (run `bun run flux-volumes` after changing a body)",
		(body) => {
			const file = path.join(
				import.meta.dirname,
				"built",
				`${body}.generated.json`
			);
			expect(readFileSync(file, "utf8")).toBe(renderBuilt(body));
		},
		BUILD_MS
	);
});
