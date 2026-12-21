// PROTOTYPE (throwaway, wayfinder "Thread screen feel", #1271). Never merge to dev.
// Fake Chat v1 timeline: messages, cards and timeline events, plus the row model the
// three variants draw from.

export type Status =
	| "waiting"
	| "sending"
	| "sent"
	| "read"
	| "notSent"
	| "blocked";

export type CardKind =
	| "crisis"
	| "howToRespond"
	| "warning"
	| "reportOutcome"
	// #1290: the seeker's card at accept, as a timeline card (A, B) or as C's big empty-thread hero.
	| "safetyTips"
	| "safetyHero";

export interface ProtoMessage {
	at: number;
	deleted?: boolean;
	edited?: boolean;
	id: string;
	kind: "message";
	mine: boolean;
	reactions?: { emoji: string; mine: boolean }[];
	reason?: string;
	removed?: boolean;
	replyTo?: string;
	status?: Status;
	text: string;
}

export interface ProtoEvent {
	at: number;
	id: string;
	kind: "event";
	text: string;
}

export interface ProtoCard {
	at: number;
	card: CardKind;
	id: string;
	kind: "card";
}

export type TimelineItem = ProtoMessage | ProtoEvent | ProtoCard;

export interface DividerRow {
	id: string;
	kind: "divider";
	label: string;
}

export interface MessageRow {
	big: boolean;
	first: boolean;
	id: string;
	kind: "message";
	last: boolean;
	message: ProtoMessage;
	quote?: ProtoMessage;
	/** Under this bubble: the latest Sent/Read, and every unfinished or failed send. */
	showStatus: boolean;
}

export type Row =
	| DividerRow
	| MessageRow
	| { id: string; kind: "event"; item: ProtoEvent }
	| { id: string; kind: "card"; item: ProtoCard };

const GROUP_GAP_MS = 3 * 60_000;
const EMOJI_ONLY = /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\s){1,8}$/u;

/** Hermes has no Intl.Segmenter: code points stand in for graphemes in the prototype. */
export function countGraphemes(text: string): number {
	return Array.from(text.replace(/\u200d|\ufe0f/g, "")).length;
}

export function isBigEmoji(text: string): boolean {
	const graphemes = countGraphemes(text.trim());
	return graphemes > 0 && graphemes <= 3 && EMOJI_ONLY.test(text.trim());
}

function dayLabel(at: number, now: number): string {
	const d = new Date(at);
	const today = new Date(now);
	const days = Math.round(
		(new Date(today.toDateString()).getTime() -
			new Date(d.toDateString()).getTime()) /
			86_400_000
	);
	if (days === 0) {
		return "Today";
	}
	if (days === 1) {
		return "Yesterday";
	}
	return d.toLocaleDateString(undefined, {
		day: "numeric",
		month: "short",
		weekday: "short",
	});
}

export function timeLabel(at: number): string {
	return new Date(at).toLocaleTimeString(undefined, {
		hour: "numeric",
		minute: "2-digit",
	});
}

/** Timeline in, rows out: day dividers, grouping, "Read" under your latest only. */
export function buildRows(items: TimelineItem[], now: number): Row[] {
	const byId = new Map(items.map((i) => [i.id, i]));
	const lastRead = [...items]
		.reverse()
		.find((i) => i.kind === "message" && i.mine && i.status === "read");
	const latestMine = [...items]
		.reverse()
		.find(
			(i) =>
				i.kind === "message" &&
				i.mine &&
				(i.status === "sent" || i.status === "read")
		);
	const rows: Row[] = [];
	let day = "";
	items.forEach((item, i) => {
		const label = dayLabel(item.at, now);
		if (label !== day) {
			day = label;
			rows.push({ id: `d-${item.id}`, kind: "divider", label });
		}
		if (item.kind !== "message") {
			rows.push({ id: item.id, item, kind: item.kind } as Row);
			return;
		}
		const prev = items[i - 1];
		const next = items[i + 1];
		const same = (o?: TimelineItem) =>
			o?.kind === "message" &&
			o.mine === item.mine &&
			Math.abs(o.at - item.at) < GROUP_GAP_MS &&
			dayLabel(o.at, now) === label;
		const quote = item.replyTo ? byId.get(item.replyTo) : undefined;
		rows.push({
			big: !(item.deleted || item.removed) && isBigEmoji(item.text),
			first: !same(prev) || Boolean(item.replyTo),
			id: item.id,
			kind: "message",
			last: !same(next) || Boolean(next?.kind === "message" && next.replyTo),
			message: item,
			quote: quote?.kind === "message" ? quote : undefined,
			showStatus:
				item.mine &&
				(item.status === "read"
					? item.id === lastRead?.id
					: item.status === "sent"
						? item.id === latestMine?.id
						: Boolean(item.status)),
		});
	});
	return rows;
}

export const STATUS_LABEL: Record<Status, string> = {
	blocked: "This message wasn't sent",
	notSent: "Not sent",
	read: "Read",
	sending: "Sending…",
	sent: "Sent",
	waiting: "Waiting to send",
};

export type MenuAction =
	| "reply"
	| "copy"
	| "edit"
	| "editBlocked"
	| "delete"
	| "report"
	| "pickBackUp";

export interface MenuItem {
	action: MenuAction;
	danger?: boolean;
	label: string;
	/** Greyed with "Needs a connection" while offline (the offline bar). */
	needsConnection: boolean;
}

const EDIT_WINDOW_MS = 15 * 60_000;

/** What a long-press offers for one message; reactions only where the message is live. */
export function menuFor(
	m: ProtoMessage,
	now: number
): { items: MenuItem[]; reactions: boolean } {
	if (m.status === "blocked") {
		return {
			items: [
				{ action: "editBlocked", label: "Edit", needsConnection: false },
				{ action: "copy", label: "Copy", needsConnection: false },
				{
					action: "delete",
					danger: true,
					label: "Delete",
					needsConnection: false,
				},
			],
			reactions: false,
		};
	}
	if (m.status === "notSent" || m.status === "waiting") {
		return {
			items: [
				...(m.status === "notSent"
					? [
							{
								action: "pickBackUp" as const,
								label: "Pick this back up",
								needsConnection: true,
							},
						]
					: []),
				{ action: "copy", label: "Copy", needsConnection: false },
				{
					action: "delete",
					danger: true,
					label: "Delete",
					needsConnection: false,
				},
			],
			reactions: false,
		};
	}
	const items: MenuItem[] = [
		{ action: "reply", label: "Reply", needsConnection: false },
		{ action: "copy", label: "Copy", needsConnection: false },
	];
	if (m.mine && now - m.at < EDIT_WINDOW_MS) {
		items.push({ action: "edit", label: "Edit", needsConnection: true });
	}
	items.push(
		m.mine
			? {
					action: "delete",
					danger: true,
					label: "Delete for everyone",
					needsConnection: true,
				}
			: {
					action: "report",
					danger: true,
					label: "Report",
					needsConnection: true,
				}
	);
	return { items, reactions: true };
}

/** The words under your bubble: "Read 9:41", "Delivered", "Edited · Read 9:41"… */
export function statusText(m: ProtoMessage): string {
	if (!m.status) {
		return m.edited ? "Edited" : "";
	}
	let label: string = STATUS_LABEL[m.status];
	if (m.status === "read") {
		label = `Read ${timeLabel(m.at + 90_000)}`;
	} else if (m.status === "sent") {
		label = "Delivered";
	}
	return m.edited ? `Edited · ${label}` : label;
}
