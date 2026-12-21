// PROTOTYPE (throwaway, #1271). In-memory fake of the Chat v1 send path: the outbox
// states, arrivals, reactions, edits and deletes. No backend.
import { useRef, useState } from "react";
import { INCOMING_LINES, seedTimeline } from "./proto-fixtures";
import type { ProtoMessage, TimelineItem } from "./proto-model";

export type ComposerState = "open" | "resting" | "locked" | "restricted";
export type Variant =
	| "imessage"
	| "signal"
	| "calm"
	| "blend"
	| "flat"
	| "native"
	| "droid";
type Base = "imessage" | "signal" | "calm";

/**
 * #1284: D where there's no Liquid Glass (Android, iOS < 26), three ways. Each forces its
 * look on any device, so they can be compared side by side:
 * - flat: today's fallback. D's layout with each glass piece a solid surface.
 * - native: the platform's own kit. Android: Material 3 in Compose (@expo/ui), with
 *   Google Messages' contextual bar for long-press. iOS: the same SwiftUI pieces as D,
 *   with system material where D has glass.
 * - droid: Signal-Android, in plain React Native on both platforms.
 */
export type Fallback = "flat" | "native" | "droid";

export function fallbackOf(v: Variant): Fallback | null {
	return v === "flat" || v === "native" || v === "droid" ? v : null;
}

/** D and its no-glass takes. */
export function isD(v: Variant): boolean {
	return v === "blend" || fallbackOf(v) !== null;
}

/** D wears A's header, bubbles, menu and time drag. */
export function chromeOf(v: Variant): Base {
	return isD(v) ? "imessage" : (v as Base);
}

/** ... and types and sends like B. */
export function composerOf(v: Variant): Base {
	return isD(v) ? "signal" : (v as Base);
}

const SEND_MS = 700;
const READ_MS = 2600;
const DRAIN_STEP_MS = 250;

export function useProtoThread() {
	const [items, setItems] = useState<TimelineItem[]>(() =>
		seedTimeline(Date.now())
	);
	const [offline, setOfflineState] = useState(false);
	const [composer, setComposer] = useState<ComposerState>("open");
	const [replyTo, setReplyTo] = useState<ProtoMessage | null>(null);
	const [draft, setDraft] = useState("");
	const [typing, setTyping] = useState(false);
	const [editing, setEditing] = useState<ProtoMessage | null>(null);
	const [reporting, setReporting] = useState<ProtoMessage | null>(null);
	const incoming = useRef(0);

	const patch = (id: string, p: Partial<ProtoMessage>) =>
		setItems((all) =>
			all.map((i) => (i.id === id && i.kind === "message" ? { ...i, ...p } : i))
		);

	const deliver = (id: string) => {
		patch(id, { status: "sending" });
		setTimeout(() => patch(id, { status: "sent" }), SEND_MS);
		setTimeout(() => patch(id, { status: "read" }), SEND_MS + READ_MS);
	};

	const setOffline = (next: boolean) => {
		setOfflineState(next);
		if (next) {
			return;
		}
		// Coming back online drains the outbox in order.
		const waiting = items.filter(
			(i) => i.kind === "message" && i.status === "waiting"
		);
		for (const [n, m] of waiting.entries()) {
			setTimeout(() => deliver(m.id), n * DRAIN_STEP_MS);
		}
	};

	const send = (text: string) => {
		const trimmed = text.trim();
		if (!trimmed) {
			return;
		}
		if (editing) {
			patch(editing.id, { edited: true, text: trimmed });
			setEditing(null);
			setDraft("");
			return;
		}
		const id = `mine-${Date.now()}`;
		setItems((all) => [
			...all,
			{
				at: Date.now(),
				id,
				kind: "message",
				mine: true,
				replyTo: replyTo?.id,
				status: offline ? "waiting" : "sending",
				text: trimmed,
			},
		]);
		setReplyTo(null);
		setDraft("");
		if (!offline) {
			setTimeout(() => deliver(id), 0);
		}
	};

	const receive = () => {
		setTyping(true);
		setTimeout(() => {
			setTyping(false);
			const text = INCOMING_LINES[incoming.current % INCOMING_LINES.length];
			incoming.current += 1;
			setItems((all) => [
				...all,
				{
					at: Date.now(),
					id: `in-${Date.now()}`,
					kind: "message",
					mine: false,
					text,
				},
			]);
		}, 1400);
	};

	const react = (id: string, emoji: string) =>
		setItems((all) =>
			all.map((i) => {
				if (i.id !== id || i.kind !== "message") {
					return i;
				}
				const others = (i.reactions ?? []).filter((r) => !r.mine);
				const had = i.reactions?.some((r) => r.mine && r.emoji === emoji);
				return {
					...i,
					reactions: had ? others : [...others, { emoji, mine: true }],
				};
			})
		);

	const remove = (m: ProtoMessage) => {
		if (m.status === "blocked" || m.status === "notSent") {
			setItems((all) => all.filter((i) => i.id !== m.id));
			return;
		}
		patch(m.id, { deleted: true, reactions: [], text: "" });
	};

	const editBlocked = (m: ProtoMessage) => {
		setItems((all) => all.filter((i) => i.id !== m.id));
		setDraft(m.text);
	};

	const startEdit = (m: ProtoMessage) => {
		setEditing(m);
		setReplyTo(null);
		setDraft(m.text);
	};
	const cancelEdit = () => {
		setEditing(null);
		setDraft("");
	};

	return {
		actions: {
			cancelEdit,
			editBlocked,
			react,
			receive,
			remove,
			send,
			setComposer,
			setDraft,
			setOffline,
			setReplyTo,
			setReporting,
			startEdit,
		},
		state: {
			composer,
			draft,
			editing,
			items,
			offline,
			replyTo,
			reporting,
			typing,
		},
	};
}

export type ProtoThread = ReturnType<typeof useProtoThread>;
