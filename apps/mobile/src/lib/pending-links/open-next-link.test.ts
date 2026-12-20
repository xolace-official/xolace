import { beforeEach, describe, expect, it } from "vitest";
import { setLinkOpener } from "./link-openers";
import { type OpenGate, SHOW_TIMEOUT_MS } from "./open-gate";
import { openNextLink } from "./open-next-link";
import {
	type LinkKind,
	type PendingOpen,
	referrerValue,
} from "./pending-link-model";
import {
	keepLink,
	noteLinkPromptDue,
	resetPendingLinksForTest,
} from "./pending-links";

const kind = (name: string): LinkKind => ({
	fromLink: (path) => new RegExp(`^/${name}/(\\w+)$`).exec(path)?.[1],
	fromReferrer: (referrer) => referrerValue(referrer, name),
	name,
	openPath: (value) => `/${name}/${value}`,
});
const GIFT = kind("gift");
const OTHER = kind("other");
const KINDS = [GIFT, OTHER];

/** Sheets, as `isPresentedRoute` sees them. */
const SHEETS = ["/gift-code", "/gift/abc"];

/**
 * The opener as mounted: each look is a render at a path and a time, as
 * `PendingLinksOpener` makes them, and `opened` lists what each kind's opener
 * was asked to open.
 */
function mountOpener() {
	const opened: string[] = [];
	const record = (name: string) => (open: PendingOpen) =>
		opened.push(
			open.type === "link" ? `${name}:${open.value}` : `${name}:prompt`
		);
	setLinkOpener(GIFT, record("gift"));
	setLinkOpener(OTHER, record("other"));
	let gate: OpenGate = null;
	const look = (pathname: string, now = 0) => {
		gate = openNextLink(
			gate,
			{ now, pathname, presented: SHEETS.includes(pathname), uncovered: true },
			KINDS,
			"ios"
		);
		return [...opened];
	};
	return { look };
}

describe("the opener, with two kinds waiting", () => {
	beforeEach(() => {
		resetPendingLinksForTest();
		noteLinkPromptDue(GIFT);
		keepLink(OTHER, "xyz", "paste");
	});

	it("opens the second only once the first one's sheet has closed", () => {
		const { look } = mountOpener();
		expect(look("/today")).toEqual(["gift:prompt"]);
		// The store changed (the prompt was taken): it looks again before the sheet shows.
		expect(look("/today")).toEqual(["gift:prompt"]);
		expect(look("/gift-code")).toEqual(["gift:prompt"]);
		expect(look("/today")).toEqual(["gift:prompt", "other:xyz"]);
	});

	it("opens the second only once the first one's pushed page is gone", () => {
		resetPendingLinksForTest();
		keepLink(OTHER, "xyz", "paste");
		keepLink(GIFT, "abc", "typed");
		const { look } = mountOpener();
		expect(look("/today")).toEqual(["gift:abc"]);
		// A pushed page, not a sheet, and pages further in from it.
		expect(look("/gift-page")).toEqual(["gift:abc"]);
		expect(look("/gift-page/more")).toEqual(["gift:abc"]);
		expect(look("/gift-page")).toEqual(["gift:abc"]);
		expect(look("/today")).toEqual(["gift:abc", "other:xyz"]);
	});

	it("opens the second if the first one's screen never shows", () => {
		const { look } = mountOpener();
		expect(look("/today", 0)).toEqual(["gift:prompt"]);
		expect(look("/today", SHOW_TIMEOUT_MS - 1)).toEqual(["gift:prompt"]);
		expect(look("/today", SHOW_TIMEOUT_MS)).toEqual([
			"gift:prompt",
			"other:xyz",
		]);
	});

	it("keeps waiting while the first one's screen is up, however long", () => {
		const { look } = mountOpener();
		look("/today", 0);
		expect(look("/gift-code", 10)).toEqual(["gift:prompt"]);
		expect(look("/gift-code", SHOW_TIMEOUT_MS * 10)).toEqual(["gift:prompt"]);
	});

	it("opens nothing on the landing hand-off or under a sheet already up", () => {
		const { look } = mountOpener();
		expect(look("/")).toEqual([]);
		expect(look("/gift/abc")).toEqual([]);
		expect(look("/today")).toEqual(["gift:prompt"]);
	});
});
