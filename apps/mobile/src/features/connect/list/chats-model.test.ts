import { describe, expect, it } from "vitest";
import {
	ADE_DECLINED,
	ARCHIVED_ONLY,
	CONVERSATIONS,
	ESI,
	KOJO,
	MAYA,
	NO_CHATS,
	NOW,
	REN_ARCHIVED,
	SEEKER_REQUEST,
	STREAM,
} from "../dev/fixtures";
import {
	archivedCount,
	archivedRows,
	chatRows,
	chatsEmpty,
	landingSegment,
	pairRow,
	unreadBadge,
} from "./chats-model";

const US = { hour12: true, locale: "en-US" };
const row = (c: Parameters<typeof pairRow>[0]) => pairRow(c, STREAM, NOW, US);

describe("chatRows", () => {
	it("pins the channel first, then the active chats in order", () => {
		const rows = chatRows(CONVERSATIONS, STREAM, NOW, US);
		expect(rows.map((r) => r.id)).toEqual(["xolace", MAYA.id, KOJO.id, ESI.id]);
	});
});

describe("pairRow", () => {
	it("drops line 2 for an open chat Stream hasn't loaded", () => {
		expect(pairRow(MAYA, {}, NOW).line).toBeNull();
	});

	it("marks a Xolacer's incoming request with a dot", () => {
		expect(row(SEEKER_REQUEST).requestDot).toBe(true);
	});

	it("mutes a closed request and offers delete only there", () => {
		const ade = row(ADE_DECLINED);
		expect(ade.muted).toBe(true);
		expect(ade.menu).toEqual({
			archived: true,
			canClose: false,
			canDelete: true,
		});
	});

	it("offers Close only to the Xolacer on an open chat", () => {
		const own = { ...MAYA, role: "xolacer" as const };
		expect(row(own).menu.canClose).toBe(true);
		expect(row(MAYA).menu.canClose).toBe(false);
	});
});

describe("archived", () => {
	it("lists only archived pair chats and counts them", () => {
		expect(archivedRows(CONVERSATIONS, STREAM, NOW).map((r) => r.id)).toEqual([
			ADE_DECLINED.id,
			REN_ARCHIVED.id,
		]);
		expect(archivedCount(CONVERSATIONS)).toBe(2);
	});
});

describe("chatsEmpty", () => {
	it("tells none from all-archived", () => {
		expect(chatsEmpty(CONVERSATIONS)).toBeNull();
		expect(chatsEmpty(NO_CHATS)).toBe("none");
		expect(chatsEmpty(ARCHIVED_ONLY)).toBe("archived");
	});
});

describe("landingSegment", () => {
	it("takes what was picked, else Chats once there's any row", () => {
		expect(landingSegment("xolacers", CONVERSATIONS)).toBe("xolacers");
		expect(landingSegment(null, NO_CHATS)).toBe("chats");
		expect(landingSegment(null, [])).toBe("xolacers");
	});
});

describe("unreadBadge", () => {
	it("caps the label, never the spoken count", () => {
		expect(unreadBadge(0)).toBeNull();
		expect(unreadBadge(150)?.label).toBe("99+");
	});
});
