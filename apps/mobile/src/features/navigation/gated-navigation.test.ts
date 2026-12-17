import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGraph, featureOf, relative, SRC } from "@/features/import-graph";

const IMPORT_ALIAS = /\s+as\s+/;
const SEND_ROUTE_CALL = /\bsendRoute\(/;
const LINK_THROUGH_GATE_CALL = /\blinkThroughGate\(/;

/**
 * On iOS a screen opened while the app lock covers the app stacks above the cover (#1140),
 * so what can open one by itself goes through `lib/navigation-gate`. This scans the places
 * known to: every root host (with the code it reaches in its own feature), the
 * notification tap handler, the deep-link rewrite, and the screens that open one from an
 * effect (welcome back, the update notice, the player's paywall, Talk's refusal). It can't find a new
 * self-started open anywhere else; add the file here when you write one.
 *
 * The screens also open things from taps, which the cover blocks. Those stay direct and
 * are listed by call, so a new direct open there fails until someone decides it's a tap.
 */
const HOSTS = path.join(SRC, "features", "navigation", "hosts.ts");
const NOTIFICATIONS = path.join(SRC, "lib", "use-notifications.ts");
const NATIVE_INTENT = path.join(SRC, "app", "+native-intent.tsx");
const SCREEN_TAPS: Record<string, string[]> = {
	[path.join("features", "coming-back", "use-coming-back.ts")]: [],
	[path.join("features", "app-update", "use-update-prompt.ts")]: [],
	[path.join("features", "player", "use-player.ts")]: [
		'push("/crisis-resources")',
		'replace("/(protected)")',
	],
	[path.join("features", "talk", "use-talk-screen.ts")]: [
		"Linking.openURL(…)",
		'push("/crisis-resources?from=talk")',
		'push("/more-talk-time")',
		'push("/talk-kept")',
		'push("/talk-style")',
	],
};

const OPENS = "push|navigate|replace|dismissTo|dismissAll|dismiss|reset";
const IMPORTED = /import\s*\{([^}]*)\}\s*from\s*["']expo-router["']/g;
const BOUND = /\bconst\s+(\w+)\s*=\s*use(?:Router|Navigation)\s*\(/g;
const ELSEWHERE: [RegExp, string][] = [
	[/\bgoHome\(/g, "goHome()"],
	[/\bLinking\.openURL\(/g, "Linking.openURL(…)"],
	[/<Redirect\b/g, "<Redirect>"],
];

/** Every name the router goes by in a file: imported (renamed too) or from a hook. */
function routerNames(code: string): string[] {
	const names = new Set<string>();
	for (const [, list = ""] of code.matchAll(IMPORTED)) {
		for (const entry of list.split(",")) {
			const [name, alias] = entry.trim().split(IMPORT_ALIAS);
			if (name === "router") {
				names.add(alias ?? name);
			}
		}
	}
	for (const [, name] of code.matchAll(BOUND)) {
		if (name) {
			names.add(name);
		}
	}
	return [...names];
}

/** The screen opens a file makes without the gate, as `method("href")`. */
function directOpens(code: string): string[] {
	const calls: string[] = [];
	for (const name of routerNames(code)) {
		const call = new RegExp(
			`\\b${name}\\.(${OPENS})\\(\\s*(?:"([^"]*)"|'([^']*)')?`,
			"g"
		);
		for (const [, method, double, single] of code.matchAll(call)) {
			const href = double ?? single;
			calls.push(href === undefined ? `${method}(…)` : `${method}("${href}")`);
		}
	}
	for (const [pattern, label] of ELSEWHERE) {
		for (const _ of code.matchAll(pattern)) {
			calls.push(label);
		}
	}
	return calls.sort();
}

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

describe("finding direct opens", () => {
	it("sees renamed routers, hook routers, dismissTo and the other ways out", () => {
		const code = [
			'import { router as r, useLocalSearchParams } from "expo-router";',
			"const nav = useRouter();",
			"const held = useNavigationHeld();",
			'r.dismissTo("/today");',
			"nav.navigate({ pathname: '/x' });",
			"goHome();",
			"Linking.openURL(url);",
			"items.push(1);",
		].join("\n");
		expect(directOpens(code)).toEqual([
			"Linking.openURL(…)",
			'dismissTo("/today")',
			"goHome()",
			"navigate(…)",
		]);
	});
});

describe("screens the app opens by itself", () => {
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

	it("open from root hosts, notification taps and deep links only through the gate", () => {
		const direct = [...hosts, NOTIFICATIONS, NATIVE_INTENT]
			.filter((file) => directOpens(read(file)).length > 0)
			.map(relative);
		expect(direct).toEqual([]);
	});

	it.each(Object.entries(SCREEN_TAPS))(
		"%s opens directly only from its taps",
		(file, taps) => {
			const code = read(path.join(SRC, file));
			expect(directOpens(code)).toEqual([...taps].sort());
			expect(code).toMatch(SEND_ROUTE_CALL);
		}
	);

	it("hands notification taps and deep links to the gate", () => {
		expect(read(NOTIFICATIONS)).toMatch(SEND_ROUTE_CALL);
		expect(read(NATIVE_INTENT)).toMatch(LINK_THROUGH_GATE_CALL);
	});
});
