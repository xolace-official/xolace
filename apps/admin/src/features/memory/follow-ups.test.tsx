import { cleanup, render, screen, within } from "@testing-library/react";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it } from "vitest";

import { FollowUps } from "./follow-ups";
import type { UserMemory } from "./types";

afterEach(cleanup);

const OLDEST_LEFT_OUT = /the oldest are left out/;
const AT = Date.UTC(2026, 11, 12, 12);
const SESSION = "session_1" as Id<"sessions">;
const id = (n: number) => `item_${n}` as Id<"memory_items">;

type FollowUp = UserMemory["followUps"][number];

const FOLLOW_UPS: FollowUp[] = [
	{
		anchor: {
			item: {
				id: id(5),
				inReach: true,
				latest: true,
				origin: "stated",
				text: "Calling their sister helps.",
				type: "tool",
				version: 1,
			},
			itemStored: true,
			kind: "tool",
			questions: { before: "Did calling your sister help again?" },
			touchesCare: false,
		},
		anchorAnswer: "a_little",
		createdAt: AT,
		escalationDerived: false,
		id: "card_1" as Id<"follow_up_cards">,
		outcomes: [
			{
				answer: "lighter",
				at: AT,
				id: "event_1" as Id<"memory_outcome_events">,
				replaced: { item: null, spentStart: true },
				tool: {
					id: id(5),
					inReach: true,
					latest: true,
					origin: "stated",
					text: "Calling their sister helps.",
					type: "tool",
					version: 1,
				},
				weightAfter: 0.65,
				weightBefore: 0.6,
			},
		],
		resolvedAt: AT,
		response: "lighter",
		sessionId: SESSION,
		status: "resolved",
		tier: "standard",
		undone: { at: AT, item: null },
	},
	{
		anchor: {
			item: null,
			itemStored: true,
			kind: "told_item",
			questions: null,
			touchesCare: false,
		},
		createdAt: AT - 1,
		escalationDerived: false,
		id: "card_2" as Id<"follow_up_cards">,
		outcomes: [
			{
				answer: "heavier",
				at: AT,
				id: "event_2" as Id<"memory_outcome_events">,
				tool: null,
				weightAfter: 0.45,
			},
		],
		response: "heavier",
		sessionId: "session_2" as Id<"sessions">,
		status: "resolved",
		tier: "elevated",
	},
	{
		anchor: {
			item: null,
			itemStored: false,
			questions: null,
			touchesCare: false,
		},
		createdAt: AT - 2,
		escalationDerived: false,
		id: "card_3" as Id<"follow_up_cards">,
		outcomes: [],
		response: "still_here",
		sessionId: "session_3" as Id<"sessions">,
		status: "resolved",
		tier: "standard",
	},
];

/** The row holding `text`. */
const rowWith = (text: string) =>
	within(screen.getByText(text).closest("tr") as HTMLElement);

describe("FollowUps (#1114)", () => {
	it("shows a follow-up's anchor, answer and the weight its outcome event moved", () => {
		render(<FollowUps capped={false} followUps={FOLLOW_UPS} />);

		const row = rowWith("“Did calling your sister help again?”");
		expect(row.getByText("Tool")).toBeTruthy();
		expect(row.getByText("A little")).toBeTruthy();
		expect(row.getByText("reads as Lighter")).toBeTruthy();
		expect(row.getAllByText("Calling their sister helps.")).toHaveLength(2);
		expect(row.getByText("0.60 → 0.65 (+0.05)", { exact: false })).toBeTruthy();
		expect(
			row.getByText("(and gave back its I'll do it)", { exact: false })
		).toBeTruthy();
		expect(row.getByText("Pick undone", { exact: false })).toBeTruthy();
	});

	it("shows a forgotten anchor and tool as gone, an old event's missing weight, and an old card as its mirror", () => {
		render(<FollowUps capped={false} followUps={FOLLOW_UPS} />);

		const forgotten = rowWith("Told item");
		expect(forgotten.getAllByText("Forgotten or purged since")).toHaveLength(2);
		expect(
			forgotten.getByText("(before not recorded)", { exact: false })
		).toBeTruthy();

		const old = rowWith("no anchor stored");
		expect(old.getByText("Mirror")).toBeTruthy();
		expect(old.getByText("Still with it")).toBeTruthy();
		expect(old.getByText("No tool credited")).toBeTruthy();
	});

	it("says when they have more follow-ups than the view read", () => {
		render(<FollowUps capped followUps={FOLLOW_UPS} />);

		expect(screen.getByText(OLDEST_LEFT_OUT)).toBeTruthy();
	});
});
