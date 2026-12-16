import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGraph, featureOf, relative, SRC } from "@/features/import-graph";

/**
 * On iOS a screen the app opens by itself while the app lock covers it stacks above the
 * cover (#1140), so that navigation goes through `lib/navigation-gate`, never straight to
 * the router. These are the places that navigate by themselves: every root host (with
 * the code it reaches in its own feature), the notification tap handler, and the
 * deep-link rewrite.
 */
const NAVIGATES = /\brouter\.(push|navigate|replace)\(|\bgoHome\(/;
const HOSTS = path.join(SRC, "features", "navigation", "hosts.ts");
const NOTIFICATIONS = path.join(SRC, "lib", "use-notifications.ts");
const NATIVE_INTENT = path.join(SRC, "app", "+native-intent.tsx");

function rootHostCode(): string[] {
	const graph = buildGraph();
	const seen = new Set<string>();
	const walk = (file: string, feature: string) => {
		if (seen.has(file)) {
			return;
		}
		seen.add(file);
		for (const { targets } of graph.get(file) ?? []) {
			for (const target of targets) {
				if (featureOf(target) === feature) {
					walk(target, feature);
				}
			}
		}
	};
	for (const { targets } of graph.get(HOSTS) ?? []) {
		for (const target of targets) {
			const feature = featureOf(target);
			if (feature && feature !== "navigation" && feature !== "launch") {
				walk(target, feature);
			}
		}
	}
	return [...seen];
}

const read = (file: string) => fs.readFileSync(file, "utf8");

describe("navigation the app starts by itself", () => {
	const hosts = rootHostCode();

	it("reaches every root host's code", () => {
		const files = hosts.map(relative);
		expect(files).toContain(
			path.join("features", "gifts", "link", "gift-link-host.tsx")
		);
		expect(files).toContain(
			path.join("features", "ratings", "use-open-ask.ts")
		);
		expect(files).toContain(
			path.join("features", "connect", "age-gate", "age-gate-store.ts")
		);
	});

	it("goes through the navigation gate, never straight to the router", () => {
		const direct = [...hosts, NOTIFICATIONS, NATIVE_INTENT]
			.filter((file) => NAVIGATES.test(read(file)))
			.map(relative);
		expect(direct).toEqual([]);
	});

	it("hands notification taps and deep links to the gate", () => {
		expect(read(NOTIFICATIONS)).toMatch(/\bsendRoute\(/);
		expect(read(NATIVE_INTENT)).toMatch(/\blinkThroughGate\(/);
	});
});
