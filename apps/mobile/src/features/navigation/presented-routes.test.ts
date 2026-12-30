import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	isPresentedRoute,
	NATIVE_PRESENTATIONS,
	NESTED_SHEETS,
	PRESENTED_ROUTES,
} from "@/features/navigation/presented-routes";
import { SHEETS_ON_TAP } from "@/lib/sheets-on-tap";

const PROTECTED = path.resolve(import.meta.dirname, "../../app/(protected)");

describe("isPresentedRoute", () => {
	it("knows a presented sheet is presented over the app", () => {
		expect(isPresentedRoute("/check-in")).toBe(true);
	});
});

function nestedLayouts(dir = PROTECTED, folder = ""): [string, string][] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		if (!entry.isDirectory()) {
			return [];
		}
		const sub = path.join(dir, entry.name);
		const name = folder ? `${folder}/${entry.name}` : entry.name;
		const layout = path.join(sub, "_layout.tsx");
		const own: [string, string][] = existsSync(layout)
			? [[name, readFileSync(layout, "utf8")]]
			: [];
		return [...own, ...nestedLayouts(sub, name)];
	});
}

const OPTIONS_CONST = /const (\w+)\s*=\s*\{([^}]*)\}/g;
const PRESENTATION = /presentation:\s*"(\w+)"/;
const SCREEN = /<Stack\.Screen\s+name="([^"]+)"\s+options=\{(\{[^}]*\}|\w+)\}/g;

const ROOT_SHEET = /<Stack\.Screen\s+name="([^"]+)"\s+options=\{rootSheet\}/g;

function presentedIn(folder: string, source: string): string[] {
	const native = (body: string) => {
		const kind = PRESENTATION.exec(body)?.[1];
		return kind !== undefined && NATIVE_PRESENTATIONS.has(kind);
	};
	const consts = new Map(
		[...source.matchAll(OPTIONS_CONST)].map(([, name, body]) => [name, body])
	);
	return [...source.matchAll(SCREEN)].flatMap(([, screen, options = ""]) => {
		const body = options.startsWith("{")
			? options
			: (consts.get(options) ?? "");
		const route = `${folder}/${screen}`.replace(/\([^)]+\)\//g, "");
		return native(body) ? [route] : [];
	});
}

describe("NESTED_SHEETS", () => {
	it("lists every sheet a nested layout presents, so none slips past the arrival's gate", () => {
		const found = nestedLayouts().flatMap(([folder, source]) =>
			presentedIn(folder, source)
		);
		expect(found).toContain("settings/reach");
		expect(
			found.filter((route) => !NESTED_SHEETS.includes(route as never))
		).toEqual([]);
	});
});

describe("SHEETS_ON_TAP", () => {
	/** The root layout's own, over every group: it is no root screen and no nested one. */
	const root = readFileSync(path.resolve(PROTECTED, "../_layout.tsx"), "utf8");
	const own = [...root.matchAll(ROOT_SHEET)].map(([, name]) => name ?? "");
	const sheets = [...PRESENTED_ROUTES, ...own];
	const placed = Object.keys(SHEETS_ON_TAP);

	it("says of every sheet what a tapped notification does to it", () => {
		expect(own).toEqual(["update"]);
		expect(sheets.filter((name) => !placed.includes(name))).toEqual([]);
	});

	it("names only sheets, and steps inside one", () => {
		expect(
			placed.filter(
				(name) =>
					!sheets.some(
						(sheet) => name === sheet || name.startsWith(`${sheet}/`)
					)
			)
		).toEqual([]);
	});
});
