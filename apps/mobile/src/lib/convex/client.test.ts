/**
 * Failure mode: the connection to Convex opens only once something uses it, so sign-in has its
 * token and still waits for the socket. Nothing breaks; every launch is just slower.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, expect, it, vi } from "vitest";

const socket = vi.hoisted(() => ({ opened: 0 }));

vi.hoisted(() => {
	vi.resetModules();
});
vi.mock("convex/react", () => ({
	ConvexReactClient: class {
		connectionState() {
			socket.opened += 1;
		}
	},
}));
afterAll(() => {
	vi.unstubAllEnvs();
	vi.resetModules();
});

it("opens the connection as soon as it loads", async () => {
	vi.stubEnv("EXPO_PUBLIC_CONVEX_URL", "https://example.convex.cloud");
	await import("./client");
	expect(socket.opened).toBe(1);
});

it("loads before the rest of the app", () => {
	const layout = readFileSync(
		path.resolve(import.meta.dirname, "../../app/_layout.tsx"),
		"utf8"
	);
	const imports = [...layout.matchAll(/^import .*?"(.+)";$/gm)].map(
		([, from]) => from
	);
	expect(imports.slice(0, 2)).toEqual([
		"@/lib/clerk-online-polyfill",
		"@/lib/convex/client",
	]);
});
