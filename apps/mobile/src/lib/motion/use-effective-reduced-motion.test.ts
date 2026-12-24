import { describe, expect, it, vi } from "vitest";
import { resolveMotionPreference } from "./use-effective-reduced-motion";

vi.mock("@xolace/backend/convex/_generated/api", () => ({
	api: { preferences: { get: "preferences.get" } },
}));
vi.mock("convex/react", () => ({ useConvexAuth: vi.fn(), useQuery: vi.fn() }));
vi.mock("./os-reduced-motion", () => ({ useOSReducedMotion: vi.fn() }));
const store = vi.hoisted(() => ({ accountPending: false }));
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (s: typeof store) => unknown) => pick(store),
}));

describe("reduced motion: the in-app preference, then the OS", () => {
	it("reads the stored tri-state first, then the legacy boolean, else follows the OS", () => {
		expect(resolveMotionPreference("full", true)).toBe("full");
		expect(resolveMotionPreference(undefined, true)).toBe("reduced");
		expect(resolveMotionPreference(undefined, false)).toBe("system");
		expect(resolveMotionPreference(undefined, undefined)).toBe("system");
	});
});
