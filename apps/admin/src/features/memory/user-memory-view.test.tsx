import { cleanup, render, screen, within } from "@testing-library/react";
import type { Id } from "@xolace/backend/dataModel";
import { afterEach, describe, expect, it } from "vitest";

import type { UserMemory } from "./types";
import { UserMemoryView } from "./user-memory-view";

afterEach(cleanup);

const MEMORY_OFF = /Personal memory is off/;
const OLDEST_LEFT_OUT = /oldest versions are left out/;
const AT = Date.UTC(2026, 11, 12, 12);
const SESSION = "session_1" as Id<"sessions">;
const id = (n: number) => `item_${n}` as Id<"memory_items">;

type Item = UserMemory["chains"][number]["versions"][number];

const version = (overrides: Partial<Item>): Item => ({
	createdAt: AT,
	id: id(1),
	importance: 0.6,
	inReach: true,
	lastSeenAt: AT,
	latest: true,
	origin: "stated",
	sightings: 1,
	source: { kind: "session" },
	status: "suggested",
	text: "Their brother is Kwame.",
	type: "person",
	version: 1,
	...overrides,
});

const DATA: UserMemory = {
	chains: [
		{
			versions: [
				version({ id: id(2), sessionId: SESSION, version: 2 }),
				version({
					id: id(1),
					inReach: false,
					latest: false,
					text: "Their brother is Kofi.",
				}),
			],
		},
		{
			versions: [
				version({
					id: id(3),
					inReach: false,
					origin: "inferred",
					source: { kind: "user" },
					status: "declined",
					text: "Mornings are hard.",
					type: "fact",
				}),
			],
		},
		{
			versions: [
				version({
					expiresAt: AT - 1,
					id: id(4),
					inReach: false,
					text: "An interview on Thursday.",
					type: "fact",
				}),
			],
		},
	],
	followUps: [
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
	],
	followUpsCapped: false,
	itemsCapped: false,
	personalMemory: true,
	profile: {
		lines: [
			{
				at: AT,
				evidence: [id(2)],
				section: "people",
				shown: true,
				text: "Kwame, their brother.",
			},
			{
				at: AT,
				evidence: [id(3)],
				section: "weighs",
				shown: false,
				text: "Hard mornings.",
			},
		],
		updatedAt: AT,
		version: 3,
		writerVersion: "profile-v1-haiku",
	},
	sessions: [{ createdAt: AT, entryType: "talk", id: SESSION }],
	signatures: [
		{
			sessionIds: [SESSION],
			shown: false,
			text: "Relief tends to follow a walk.",
			writtenAt: AT,
		},
	],
};

/** The row holding `text` inside the section titled `section`. */
const rowIn = (section: string, text: string) =>
	within(
		within(screen.getByRole("region", { name: section }))
			.getByText(text)
			.closest("tr") as HTMLElement
	);

describe("UserMemoryView", () => {
	it("shows each item's type, source, stated or guess, status, version and whether readers hold it", () => {
		render(<UserMemoryView data={DATA} readAt={AT} />);

		const row = rowIn("Memory items", "Their brother is Kwame.");
		expect(row.getByText("Person")).toBeTruthy();
		expect(row.getByText("Session")).toBeTruthy();
		expect(row.getByText("Told")).toBeTruthy();
		expect(row.getByText("Not asked")).toBeTruthy();
		expect(row.getByText("v2")).toBeTruthy();
		expect(row.getByText("Held")).toBeTruthy();

		const older = rowIn("Memory items", "Their brother is Kofi.");
		expect(older.getByText("v1 (older)")).toBeTruthy();
		expect(older.getByText("Older version")).toBeTruthy();

		const guess = rowIn("Memory items", "Mornings are hard.");
		expect(guess.getByText("Guess")).toBeTruthy();
		expect(guess.getByText("User")).toBeTruthy();
		expect(guess.getAllByText("Declined")).toHaveLength(2);

		const expired = rowIn("Memory items", "An interview on Thursday.");
		expect(expired.getByText("Expired")).toBeTruthy();
	});

	it("shows each memory profile line with the items it cites, and whether readers see it", () => {
		render(<UserMemoryView data={DATA} readAt={AT} />);

		const shown = rowIn("Memory profile", "Kwame, their brother.");
		expect(shown.getByText("People")).toBeTruthy();
		expect(shown.getByText("Their brother is Kwame.")).toBeTruthy();
		expect(shown.getByText("Shown")).toBeTruthy();

		const hidden = rowIn("Memory profile", "Hard mornings.");
		expect(hidden.getByText("Mornings are hard.")).toBeTruthy();
		expect(hidden.getByText("Hidden")).toBeTruthy();
	});

	it("marks an emotional signature readers don't see", () => {
		render(<UserMemoryView data={DATA} readAt={AT} />);

		const signature = rowIn(
			"Emotional signatures",
			"Relief tends to follow a walk."
		);
		expect(signature.getByText("Hidden")).toBeTruthy();
	});

	it("says when memory keeps more items than the view read", () => {
		render(
			<UserMemoryView data={{ ...DATA, itemsCapped: true }} readAt={AT} />
		);

		expect(screen.getByText(OLDEST_LEFT_OUT)).toBeTruthy();
	});

	it("lists the sessions behind their memory by id and kind", () => {
		render(<UserMemoryView data={DATA} readAt={AT} />);

		const session = rowIn("Sessions", SESSION);
		expect(session.getByText("Talk")).toBeTruthy();
	});

	it("shows a follow-up's anchor, answer and the weight its outcome event moved", () => {
		render(<UserMemoryView data={DATA} readAt={AT} />);

		const row = rowIn("Follow-ups", "“Did calling your sister help again?”");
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
		render(<UserMemoryView data={DATA} readAt={AT} />);

		const forgotten = rowIn("Follow-ups", "Told item");
		expect(forgotten.getAllByText("Forgotten or purged since")).toHaveLength(2);
		expect(
			forgotten.getByText("(before not recorded)", { exact: false })
		).toBeTruthy();

		const old = rowIn("Follow-ups", "no anchor stored");
		expect(old.getByText("Mirror")).toBeTruthy();
		expect(old.getByText("Still with it")).toBeTruthy();
		expect(old.getByText("No tool credited")).toBeTruthy();
	});

	it("says memory keeps nothing while personal memory is off", () => {
		render(
			<UserMemoryView
				data={{
					chains: [],
					followUps: [],
					followUpsCapped: false,
					itemsCapped: false,
					personalMemory: false,
					profile: null,
					sessions: [],
					signatures: [],
				}}
				readAt={AT}
			/>
		);

		expect(screen.getByText(MEMORY_OFF)).toBeTruthy();
		expect(screen.queryByText("Memory items")).toBeNull();
	});
});
