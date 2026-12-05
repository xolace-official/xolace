import { describe, expect, it } from "vitest";
import { pieceMenu } from "./menu-items";

const offOf = (reach: Parameters<typeof pieceMenu>[0]) =>
	Object.fromEntries(pieceMenu(reach).map((i) => [i.key, i.off]));

describe("pieceMenu: the ⋯ menu without a connection (#1009)", () => {
	it("offers everything while Xolace can be reached", () => {
		expect(offOf("reachable")).toEqual({
			delete: null,
			makeAgain: null,
			rename: null,
		});
	});

	it.each(["offline", "cant_reach"] as const)(
		"%s: Rename and Delete wait, Make again still fills the composer",
		(reach) => {
			expect(offOf(reach)).toEqual({
				delete: "Needs a connection.",
				makeAgain: null,
				rename: "Needs a connection.",
			});
		}
	);

	it("keeps its order on both platforms", () => {
		expect(pieceMenu("offline").map((i) => i.key)).toEqual([
			"rename",
			"makeAgain",
			"delete",
		]);
	});
});
