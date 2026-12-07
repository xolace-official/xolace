import { describe, expect, it } from "vitest";
import { pieceMenu } from "./menu-items";

const offOf = (reach: Parameters<typeof pieceMenu>[0]) =>
	Object.fromEntries(pieceMenu(reach).map((i) => [i.key, i.off]));

describe("pieceMenu: the ⋯ menu without a connection (#1009)", () => {
	it.each(["offline", "cant_reach"] as const)(
		"%s: Rename and Delete wait, Make again still fills the composer",
		(reach) => {
			const off = offOf(reach);
			expect(off.rename).not.toBeNull();
			expect(off.delete).not.toBeNull();
			expect(off.makeAgain).toBeNull();
		}
	);
});
