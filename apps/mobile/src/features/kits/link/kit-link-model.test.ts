import { existsSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LinkOpener } from "@/lib/pending-links/link-openers";
import { renderTree } from "@/lib/test/mount-hook";
import { KitLinkHost } from "./kit-link-host";
import { KIT_LINK, kitFromLink, kitFromReferrer } from "./kit-link-model";

const ID = "k3x9p2m7q1w8e5r4t6y0u2i9";
const app = vi.hoisted(() => ({
	onOpen: null as LinkOpener | null,
	open: undefined as boolean | undefined,
	sent: [] as unknown[],
}));
vi.mock("convex/react", () => ({ useQuery: () => app.open }));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
}));
vi.mock("@/lib/navigation-gate", () => ({
	sendRoute: (route: unknown) => app.sent.push(route),
}));
vi.mock("@/lib/pending-links/pending-link-host", () => ({
	PendingLinkHost: ({ onOpen }: { onOpen: LinkOpener }) => {
		app.onOpen = onOpen;
		return null;
	},
}));

afterEach(() => {
	app.onOpen = null;
	app.open = undefined;
	app.sent = [];
});

describe("a kit's share link", () => {
	it("is read from the app's scheme and the web app's host, whatever follows it", () => {
		expect(kitFromLink(`xolace://kit/${ID}`)).toBe(ID);
		expect(kitFromLink(`/kit/${ID}`)).toBe(ID);
		expect(kitFromLink(`https://app.xolaceinc.com/kit/${ID}/?s=1`)).toBe(ID);
		expect(kitFromReferrer(`utm_content%3Dkit_${ID}`)).toBe(ID);
	});

	it("is never read from another site, another path or an id no link has", () => {
		expect(kitFromLink(`https://evil.example/kit/${ID}`)).toBeUndefined();
		expect(
			kitFromLink(`https://app.xolaceinc.com.evil.example/kit/${ID}`)
		).toBeUndefined();
		expect(kitFromLink(`xolace://kits/${ID}`)).toBeUndefined();
		expect(kitFromLink(`xolace://kit/${ID}/more`)).toBeUndefined();
		expect(kitFromLink("xolace://kit/exam-night")).toBeUndefined();
		expect(
			kitFromLink("xolace://kit/..%2Fsettings%2Faccount0")
		).toBeUndefined();
		expect(kitFromReferrer("gift_K7QX29PM")).toBeUndefined();
	});
});

describe("KitLinkHost", () => {
	it("opens nothing until the server says links may open: the link waits on the phone", () => {
		renderTree(createElement(KitLinkHost)).unmount();
		app.open = false;
		renderTree(createElement(KitLinkHost)).unmount();
		expect(app.onOpen).toBeNull();
	});

	it("pushes the kit's real route, and names the very path the app will be at", () => {
		app.open = true;
		const { unmount } = renderTree(createElement(KitLinkHost));
		const at = app.onOpen?.({ origin: "paste", type: "link", value: ID });
		const [{ href }] = app.sent as [
			{ href: { params: Record<string, string>; pathname: string } },
		];
		expect(
			existsSync(
				path.resolve(
					import.meta.dirname,
					`../../../app/(protected)${href.pathname}.tsx`
				)
			)
		).toBe(true);
		// `usePathname` fills each `[param]`, and shows no group and no query.
		const shown = href.pathname.replace(/\[(\w+)\]/g, (_, param: string) =>
			encodeURIComponent(href.params[param] ?? "")
		);
		expect(at).toBe(shown);
		expect(KIT_LINK.openPath(ID)).toBe(shown);
		expect(href.params.origin).toBe("paste");
		unmount();
	});
});
