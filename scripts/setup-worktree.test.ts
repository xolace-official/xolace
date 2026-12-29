import { describe, expect, test } from "bun:test";
import { splitEnvNames } from "./lib/convex-worktree";
import {
	definesConvexDeployment,
	parseSetupArgs,
	planEnvLinks,
} from "./setup-worktree";

describe("env file discovery", () => {
	test("never links the env file the Convex CLI writes, even without a deployment yet", () => {
		const plan = planEnvLinks(["packages/backend/.env.local"], {
			definesConvexDeployment: () => false,
			inMain: () => true,
			inWorktree: () => false,
			isConvexCliFile: (file) => file === "packages/backend/.env.local",
		});
		expect(plan).toHaveLength(1);
		expect(plan[0]?.action).toBe("skip");
	});

	test("detects a CONVEX_DEPLOYMENT assignment, not a mention", () => {
		expect(definesConvexDeployment("CONVEX_DEPLOYMENT=dev:foo-123\n")).toBe(
			true
		);
		expect(
			definesConvexDeployment("# x\nexport CONVEX_DEPLOYMENT = dev:foo\n")
		).toBe(true);
		expect(definesConvexDeployment("CONVEX_URL=https://x.convex.cloud\n")).toBe(
			false
		);
		expect(
			definesConvexDeployment("NEXT_PUBLIC_CONVEX_DEPLOYMENT_NOTE=1\n")
		).toBe(false);
	});
});

describe("voice keys", () => {
	const names = [
		"ANTHROPIC_API_KEY",
		"ELEVENLABS_AGENTS_API_KEY",
		"ELEVENLABS_VOICE_API_KEY",
		"TELEGRAM_BOT_TOKEN",
	];
	const split = (...argv: string[]) =>
		splitEnvNames(names, parseSetupArgs(argv).convex.withVoice);

	test("stay out of a new deployment, and are named as skipped", () => {
		expect(split("--convex", "new")).toEqual({
			copied: ["ANTHROPIC_API_KEY"],
			excluded: ["TELEGRAM_BOT_TOKEN"],
			voice: ["ELEVENLABS_AGENTS_API_KEY", "ELEVENLABS_VOICE_API_KEY"],
		});
	});

	test("are copied with --with-voice, which never lifts the other exclusions", () => {
		expect(split("--convex", "new", "--with-voice")).toEqual({
			copied: [
				"ANTHROPIC_API_KEY",
				"ELEVENLABS_AGENTS_API_KEY",
				"ELEVENLABS_VOICE_API_KEY",
			],
			excluded: ["TELEGRAM_BOT_TOKEN"],
			voice: [],
		});
	});
});
