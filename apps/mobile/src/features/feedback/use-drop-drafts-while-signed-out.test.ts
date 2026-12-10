import { afterEach, describe, expect, it } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { draftFor, draftKey, dropAllDrafts, holdDraft } from "./feedback-draft";
import { useDropDraftsWhileSignedOut } from "./use-drop-drafts-while-signed-out";

const words = { kind: "bug", mayContact: false, text: "It froze" } as const;

afterEach(dropAllDrafts);

describe("useDropDraftsWhileSignedOut", () => {
	it("gives the same account nothing back once it has signed out and in again", () => {
		const key = draftKey("user_a", "/pieces/compose", undefined);
		holdDraft(key, words);
		const hook = renderHook(
			(p: { signedOut: boolean }) => useDropDraftsWhileSignedOut(p.signedOut),
			{ signedOut: false }
		);
		expect(draftFor(key)).toEqual(words);
		hook.rerender({ signedOut: true });
		hook.rerender({ signedOut: false });
		expect(draftFor(key)).toBeNull();
		hook.unmount();
	});
});
