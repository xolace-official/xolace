import path from "node:path";
import { describe, expect, it } from "vitest";
import { type Import, type ImportGraph, SRC } from "@/features/import-graph";
import {
	easeImportsOutsideEaseTs,
	osReducedMotionReads,
} from "@/features/motion-imports";

const pkg = (specifier: string, names: string[] = []): Import => ({
	devOnly: false,
	names,
	specifier,
	targets: [],
	typeOnly: false,
});

const graphOf = (entries: Record<string, Import[]>): ImportGraph =>
	new Map(
		Object.entries(entries).map(([rel, imports]) => [
			path.join(SRC, rel),
			imports,
		])
	);

describe("easeImportsOutsideEaseTs", () => {
	it("flags Ease imported anywhere new: a ported folder, a hub, a shared component, types too", () => {
		const graph = graphOf({
			"components/shared/aura.tsx": [
				{ ...pkg("react-native-ease"), typeOnly: true },
			],
			"features/navigation/root-screens.ts": [pkg("react-native-ease")],
			"features/today/hero/glow.tsx": [pkg("react-native-ease/uniwind")],
		});
		expect(easeImportsOutsideEaseTs(graph)).toEqual([
			"components/shared/aura.tsx -> react-native-ease",
			"features/navigation/root-screens.ts -> react-native-ease",
			"features/today/hero/glow.tsx -> react-native-ease/uniwind",
		]);
	});
});

describe("osReducedMotionReads", () => {
	it("flags Reanimated's useReducedMotion, or the whole module, in new motion code", () => {
		const graph = graphOf({
			"components/shared/aura.tsx": [
				pkg("react-native-reanimated", ["useReducedMotion", "withTiming"]),
			],
			"design/flux.tsx": [pkg("react-native-reanimated", ["useReducedMotion"])],
			"features/letters/seal.tsx": [pkg("react-native-reanimated", ["*"])],
			"features/today/hero/glow.tsx": [
				pkg("react-native-reanimated", ["useReducedMotion"]),
			],
		});
		expect(osReducedMotionReads(graph)).toEqual([
			"components/shared/aura.tsx -> react-native-reanimated useReducedMotion",
			"design/flux.tsx -> react-native-reanimated useReducedMotion",
			"features/letters/seal.tsx -> react-native-reanimated *",
			"features/today/hero/glow.tsx -> react-native-reanimated useReducedMotion",
		]);
	});
});
