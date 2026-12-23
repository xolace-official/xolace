import { readdirSync } from "node:fs";
import { basename } from "node:path";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { defaultConfig } from "next/dist/server/config-shared";
import { afterEach, expect, test, vi } from "vitest";

const ROUTE_FILES = ["page", "route", "layout", "default"];

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

/** `next.config.ts` as `next build` reads it, every wrapper included. */
async function buildConfig(tauriBuild: "1" | undefined) {
	vi.stubEnv("TAURI_BUILD", tauriBuild);
	// The varlock wrapper refuses to load without it; no value is read here.
	vi.stubEnv("__VARLOCK_ENV", "{}");
	// Nor may it leave its hook, which rewrites `.next` when the process exits.
	vi.spyOn(process, "once").mockReturnValue(process);
	vi.resetModules();
	const { default: load } = await import("../next.config");
	return {
		...defaultConfig,
		...(await load(PHASE_PRODUCTION_BUILD, { defaultConfig })),
	};
}

/** The files under `src/app/kit` that a build makes a route of. */
function kitRoutes(pageExtensions: readonly string[] = []) {
	const names = ROUTE_FILES.flatMap((file) =>
		pageExtensions.map((extension) => `${file}.${extension}`)
	);
	return readdirSync(new URL("app/kit", import.meta.url), {
		encoding: "utf8",
		recursive: true,
	}).filter((path) => names.includes(basename(path)));
}

test("a kit's page is in the server build and not in the desktop export", async () => {
	const server = await buildConfig(undefined);
	expect(server.output).toBeUndefined();
	expect(kitRoutes(server.pageExtensions)).toEqual([
		"[shareId]/page.server.tsx",
	]);

	const desktop = await buildConfig("1");
	expect(desktop.output).toBe("export");
	expect(desktop.pageExtensions).toContain("tsx");
	expect(kitRoutes(desktop.pageExtensions)).toEqual([]);
});
