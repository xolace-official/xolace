import { describe, expect, it } from "vitest";
import { TEAM_KIT } from "./dev/fixtures";
import { pageState } from "./kit-page-model";

describe("pageState", () => {
	it("is loading until the read answers", () => {
		expect(pageState(undefined)).toEqual({ phase: "loading" });
	});

	it("is ready for a kit on the shelf, saying whether you made it", () => {
		expect(pageState({ isMaker: true, kind: "shelf", kit: TEAM_KIT })).toEqual({
			isMaker: true,
			kit: TEAM_KIT,
			phase: "ready",
		});
	});

	it("is closed for anything else, including a kind a newer server sends", () => {
		expect(pageState({ kind: "closed" })).toEqual({ phase: "closed" });
		const newer = { kind: "link_only" } as unknown as Parameters<
			typeof pageState
		>[0];
		expect(pageState(newer)).toEqual({ phase: "closed" });
	});
});
