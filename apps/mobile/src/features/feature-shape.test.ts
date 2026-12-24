import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	backendCallsOutsideDataHooks,
	crossFeatureImportsFromPorted,
	devCodeInReleaseGraph,
	devImportsFromOutside,
	oldFolderImportsFromNewCode,
	portedFolderImportsFromOldCode,
	sharedModuleImportsFeatures,
} from "@/features/feature-shape";
import { type Import, type ImportGraph, SRC } from "@/features/import-graph";

const TS_EXTENSION = /\.tsx?$/;

const file = (rel: string) => path.join(SRC, rel);

const local = (rel: string, typeOnly = false): Import => ({
	devOnly: false,
	names: [],
	specifier: `@/${rel.replace(TS_EXTENSION, "")}`,
	targets: [file(rel)],
	typeOnly,
});

const pkg = (specifier: string, names: string[] = []): Import => ({
	devOnly: false,
	names,
	specifier,
	targets: [],
	typeOnly: false,
});

const graphOf = (entries: Record<string, Import[]>): ImportGraph =>
	new Map(
		Object.entries(entries).map(([rel, imports]) => [file(rel), imports])
	);

describe("oldFolderImportsFromNewCode", () => {
	it("flags a ported folder or a lower layer importing an old folder, types included", () => {
		const graph = graphOf({
			"components/shared/card.tsx": [local("features/intake/tile.tsx")],
			"design/type.ts": [local("features/intake/faces.ts", true)],
			"features/today/today-screen.tsx": [
				local("features/intake/components/intake-screen.tsx"),
			],
		});
		expect(oldFolderImportsFromNewCode(graph)).toEqual([
			"components/shared/card.tsx -> features/intake/tile.tsx",
			"design/type.ts -> features/intake/faces.ts",
			"features/today/today-screen.tsx -> features/intake/components/intake-screen.tsx",
		]);
	});
});

describe("devImportsFromOutside", () => {
	it("flags a feature's dev/ imported by its own screen or another feature", () => {
		const graph = graphOf({
			"features/today/today-screen.tsx": [
				local("features/today/dev/states.ts"),
			],
			"features/you/you-screen.tsx": [local("features/today/dev/states.ts")],
		});
		expect(devImportsFromOutside(graph)).toEqual([
			"features/today/today-screen.tsx -> features/today/dev/states.ts",
			"features/you/you-screen.tsx -> features/today/dev/states.ts",
		]);
	});
});

describe("devCodeInReleaseGraph", () => {
	it("flags app code importing src/dev/ or a feature's dev/ outside a __DEV__ guard", () => {
		const graph = graphOf({
			"app/(protected)/dev/index.tsx": [local("dev/dev-index-screen.tsx")],
			"features/settings/dev-row.tsx": [
				local("features/reach-me-on/dev/fixtures.ts"),
			],
		});
		expect(devCodeInReleaseGraph(graph)).toEqual([
			"app/(protected)/dev/index.tsx -> dev/dev-index-screen.tsx",
			"features/settings/dev-row.tsx -> features/reach-me-on/dev/fixtures.ts",
		]);
	});
});

describe("backendCallsOutsideDataHooks", () => {
	it("flags Convex, PostHog, the API, the toast and the app's wrappers outside use-*.ts", () => {
		const graph = graphOf({
			"features/today/hero/hero.tsx": [
				pkg("convex/react", ["useQuery"]),
				pkg("posthog-react-native", ["usePostHog"]),
				pkg("@xolace/backend/convex/_generated/api", ["api"]),
				pkg("heroui-native", ["useToast"]),
				local("lib/convex/use-stable-query.ts"),
			],
			"lib/convex/use-stable-query.ts": [pkg("convex/react", ["useQuery"])],
		});
		expect(backendCallsOutsideDataHooks(graph)).toHaveLength(5);
	});

	it("flags any app file that reaches the backend, and a namespace import of heroui", () => {
		const graph = graphOf({
			"features/today/hero/hero.tsx": [
				local("lib/speech/use-voice-input.ts"),
				local("lib/talk-helper.ts"),
				pkg("heroui-native", ["*"]),
			],
			"lib/speech/use-voice-input.ts": [pkg("convex/react", ["useAction"])],
			"lib/talk-helper.ts": [local("lib/speech/use-voice-input.ts")],
		});
		expect(backendCallsOutsideDataHooks(graph)).toEqual([
			"features/today/hero/hero.tsx -> lib/speech/use-voice-input.ts",
			"features/today/hero/hero.tsx -> lib/talk-helper.ts",
			"features/today/hero/hero.tsx -> heroui-native",
		]);
	});
});

describe("crossFeatureImportsFromPorted", () => {
	it("flags a ported folder importing another ported feature, types included", () => {
		const graph = graphOf({
			"features/today/today-screen.tsx": [
				local("features/letters/letter-card.tsx"),
				local("features/you/you-model.ts", true),
			],
		});
		expect(crossFeatureImportsFromPorted(graph)).toEqual([
			"features/today/today-screen.tsx -> features/letters/letter-card.tsx",
			"features/today/today-screen.tsx -> features/you/you-model.ts",
		]);
	});
});

describe("sharedModuleImportsFeatures", () => {
	it("flags a shared module importing any other feature, old or ported, types included", () => {
		const graph = graphOf({
			"features/purchases/plans.ts": [
				local("features/plus/paywall/paywall-period-picker.tsx", true),
				local("features/intake/analytics.ts"),
			],
		});
		expect(sharedModuleImportsFeatures(graph)).toEqual([
			"features/purchases/plans.ts -> features/plus/paywall/paywall-period-picker.tsx",
			"features/purchases/plans.ts -> features/intake/analytics.ts",
		]);
	});
});

describe("portedFolderImportsFromOldCode", () => {
	it("flags an old folder importing a ported one, types included", () => {
		const graph = graphOf({
			"features/intake/library-strip.tsx": [
				local("features/today/rail/rail.tsx"),
				local("features/letters/letter-model.ts", true),
			],
		});
		expect(portedFolderImportsFromOldCode(graph)).toEqual([
			"features/intake/library-strip.tsx -> features/today/rail/rail.tsx",
			"features/intake/library-strip.tsx -> features/letters/letter-model.ts",
		]);
	});
});
