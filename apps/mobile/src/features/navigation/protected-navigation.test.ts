import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { sourceFiles } from "../../../scripts/themes/test-files";

const root = join(import.meta.dirname, "../../..");
const PROTECTED = join(root, "src/app/(protected)");

// A <Redirect> or router.replace / navigate in a signed-in route stacks a second copy
// of a route already in the stack (a tab, Reflect), and who sees which group is the
// root guard's call (rootGate). Use <ReturnTo href /> or router.dismissTo.
const STACKS_A_COPY = /<Redirect\b|\brouter\.(?:replace|navigate)\(/;

/** Each one swaps itself for a route that can't already be in the stack. */
const ALLOWED = [
	// The code-entry sheet becomes the claim sheet for that code.
	"src/app/(protected)/gift-code.tsx",
];

describe("navigation from (protected) routes", () => {
	it("never redirects, replaces or navigates to a route that may already be in the stack", () => {
		const offenders = sourceFiles(PROTECTED)
			.filter((file) => STACKS_A_COPY.test(readFileSync(file, "utf8")))
			.map((file) => relative(root, file))
			.sort();
		expect(offenders).toEqual(ALLOWED);
	});
});
