import { describe, expect, it } from "vitest";
import { type BlockedMessage, blockedEdit } from "./blocked-edit";

const A = "a" as BlockedMessage["itemId"];
const B = "b" as BlockedMessage["itemId"];

describe("which blocked message the field is an edit of", () => {
	it("stays, through an emptied field, until the next message is sent", () => {
		const edit = blockedEdit();
		expect(edit.taken()).toBeUndefined();
		edit.start(A);
		edit.emptied();
		expect(edit.taken()).toBe(A);
		expect(edit.taken()).toBeUndefined();
	});

	it("puts the text in once, and again only if the field was emptied since", () => {
		const edit = blockedEdit();
		expect(edit.start(A)).toBe(true);
		expect(edit.start(A)).toBe(false);
		edit.emptied();
		expect(edit.start(A)).toBe(true);
		expect(edit.start(B)).toBe(true);
		expect(edit.taken()).toBe(B);
	});
});
