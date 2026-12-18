import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { sourceFiles } from "../../../scripts/themes/test-files";

const TEST_FILE = /\.test\.tsx?$/;

const root = join(import.meta.dirname, "../../..");
const WRAP = "clearingWidget(";
const IMPORTS_CLERK = /from "@clerk\//;
// `signOut` destructured from Clerk's hooks, under its own name or another
// (`{ signOut: out }`): every later mention of that name is Clerk's.
const FROM_CLERK_HOOK = /\{([^}]*)\}\s*=\s*use(?:Auth|Clerk)\(/g;
const BINDING = /\bsignOut\b(?:\s*:\s*(\w+))?/;
const MEMBER = /\.signOut\b/g;

/** The [start, end) spans of every clearingWidget(...) call's arguments. */
function wrapped(source: string): [number, number][] {
	const spans: [number, number][] = [];
	for (
		let at = source.indexOf(WRAP);
		at !== -1;
		at = source.indexOf(WRAP, at + 1)
	) {
		let depth = 0;
		for (let i = at + WRAP.length - 1; i < source.length; i++) {
			if (source[i] === "(") {
				depth += 1;
			} else if (source[i] === ")") {
				depth -= 1;
			}
			if (depth === 0) {
				spans.push([at, i]);
				break;
			}
		}
	}
	return spans;
}

/** Lines where Clerk's sign-out is read outside a clearingWidget(...) call. */
function unwrapped(source: string): number[] {
	const spans = wrapped(source);
	const inside = (index: number) =>
		spans.some(([a, b]) => index > a && index < b);
	const hooks = [...source.matchAll(FROM_CLERK_HOOK)].flatMap((hook) => {
		const binding = hook[1]?.match(BINDING);
		return binding
			? [{ at: hook.index, hook, name: binding[1] ?? "signOut" }]
			: [];
	});
	const inHook = (index: number) =>
		hooks.some(({ at, hook }) => index >= at && index < at + hook[0].length);
	const mentions = [
		...[...source.matchAll(MEMBER)].map((m) => m.index),
		...hooks.flatMap(({ name }) =>
			[...source.matchAll(new RegExp(`\\b${name}\\b`, "g"))]
				.map((m) => m.index)
				.filter((i) => !inHook(i))
				.filter((i) => source[i - 1] !== ".")
				// A key of that name (`signOut: clearingWidget(signOut)`) isn't a read.
				.filter((i) => !new RegExp(`^${name}\\s*:`).test(source.slice(i)))
		),
	];
	return mentions
		.filter((index) => !inside(index))
		.map((index) => source.slice(0, index).split("\n").length)
		.sort((a, b) => a - b);
}

describe("signing out", () => {
	it("goes through clearingWidget everywhere Clerk's signOut is read, so the widget never keeps the last account", () => {
		const offenders = sourceFiles()
			.filter((file) => !TEST_FILE.test(file))
			.map((file) => ({ file, source: readFileSync(file, "utf8") }))
			.filter(({ source }) => IMPORTS_CLERK.test(source))
			.flatMap(({ file, source }) =>
				unwrapped(source).map((line) => `${relative(root, file)}:${line}`)
			);
		expect(offenders).toEqual([]);
	});

	it("finds a sign-out outside the wrapper", () => {
		const hook =
			"const { signOut } = useAuth();\nconst a = clearingWidget(signOut);\nsignOut();";
		expect(unwrapped(hook)).toEqual([3]);
		expect(unwrapped("await clerk.signOut();")).toEqual([1]);
		expect(unwrapped("clearingWidget(() => clerk.signOut())();")).toEqual([]);
		expect(unwrapped("const signOut = useSignOut();\nsignOut();")).toEqual([]);
		expect(
			unwrapped(`${hook}\nrun({ signOut: clearingWidget(signOut) });`)
		).toEqual([3]);
		expect(unwrapped(`${hook}\nrun({ signOut });`)).toEqual([3, 4]);
		expect(
			unwrapped("const { isSignedIn, signOut: out } = useAuth();\nout();")
		).toEqual([2]);
		expect(
			unwrapped(
				"const { signOut: out } = useClerk();\nconst a = clearingWidget(out);"
			)
		).toEqual([]);
	});
});
