// PROTOTYPE (throwaway, #1275). One in-memory inbox shared by the Connect tab and the
// archived route (both read it), so archiving on one shows on the other. No persistence.
import { useSyncExternalStore } from "react";
import { tap } from "@/lib/haptics";
import {
	announcements,
	proto,
	seekerInbox,
	xolacerInbox,
} from "./proto-fixtures";
import type { Mute, ProtoAnnouncement, ProtoChat } from "./proto-model";

export type Variant = "imessage" | "signal" | "today" | "mix" | "flat";
/** Where Connect is in the switch-over: before the flip, the first visit after it, then normal. */
export type Stage = "holding" | "intro" | "list";
export type Me = "seeker" | "xolacer";

export interface ProtoConnectState {
	announcements: ProtoAnnouncement[];
	announcementsUnread: boolean;
	chats: ProtoChat[];
	empty: boolean;
	/** Signal's folders and iMessage's filter: which slice of the list shows. */
	filter: "all" | "unread" | "requests" | "archived";
	lettersOptIn: "unset" | "on" | "off";
	/** Letters, now a header button: the opt-in answer, and a letter waiting unopened. */
	letterWaiting: boolean;
	loading: boolean;
	me: Me;
	offline: boolean;
	/** A Xolacer's own profile: paused (taking no new requests), or not yet published. */
	paused: boolean;
	published: boolean;
	/** The request being read, or the roster sheet. */
	sheet: { kind: "request"; id: string } | { kind: "roster" } | null;
	stage: Stage;
}

const fresh = (me: Me): ProtoConnectState => ({
	announcements: announcements(),
	announcementsUnread: true,
	chats: me === "seeker" ? seekerInbox() : xolacerInbox(),
	empty: false,
	filter: "all",
	lettersOptIn: "unset",
	letterWaiting: false,
	loading: false,
	me,
	offline: false,
	paused: false,
	published: true,
	sheet: null,
	stage: "list",
});

let state = fresh("seeker");
const listeners = new Set<() => void>();
const set = (next: Partial<ProtoConnectState>) => {
	state = { ...state, ...next };
	for (const l of listeners) {
		l();
	}
};
const patch = (id: string, over: Partial<ProtoChat>) =>
	set({ chats: state.chats.map((c) => (c.id === id ? { ...c, ...over } : c)) });

const ARRIVALS = [
	"Sorry, I went quiet. Can I tell you what happened?",
	"Okay. I tried the breathing thing. It helped a little.",
	"Are you still around tonight?",
];
let arrival = 0;

export const actions = {
	accept: (id: string) => {
		patch(id, {
			at: proto(),
			last: { kind: "event", text: "You accepted. Say hello." },
			status: "open",
		});
		set({ sheet: null });
	},
	archive: (id: string, archived: boolean) => patch(id, { archived }),
	closeSheet: () => set({ sheet: null }),
	decline: (id: string) => {
		set({ chats: state.chats.filter((c) => c.id !== id), sheet: null });
	},
	markRead: (id: string, read: boolean) => patch(id, { unread: read ? 0 : 1 }),
	mute: (id: string, muted: Mute) => patch(id, { muted }),
	openRequest: (id: string) => set({ sheet: { id, kind: "request" } }),
	openRoster: () => set({ sheet: { kind: "roster" } }),
	pickBack: (id: string) =>
		patch(id, {
			at: proto(),
			last: { kind: "event", text: "You picked this back up" },
			status: "open",
		}),
	readAnnouncements: () => set({ announcementsUnread: false }),
	/** Someone writes: the newest open chat that isn't mine-only jumps to the top, unread. */
	receive: () => {
		const target =
			state.chats.find(
				(c) => c.status === "open" && !c.archived && c.id !== state.chats[0]?.id
			) ?? state.chats.find((c) => c.status === "open");
		if (!target) {
			return;
		}
		const text = ARRIVALS[arrival % ARRIVALS.length];
		arrival += 1;
		patch(target.id, {
			at: proto(),
			last: { kind: "text", mine: false, text },
			typing: false,
			unread: target.unread + 1,
		});
		tap();
	},
	reset: () => set(fresh(state.me)),
	setEmpty: (empty: boolean) => set({ empty }),
	setFilter: (filter: ProtoConnectState["filter"]) => set({ filter }),
	setLettersOptIn: (lettersOptIn: ProtoConnectState["lettersOptIn"]) =>
		set({ lettersOptIn }),
	setLetterWaiting: (letterWaiting: boolean) => set({ letterWaiting }),
	setLoading: (loading: boolean) => set({ loading }),
	setMe: (me: Me) =>
		set({ ...fresh(me), offline: state.offline, stage: state.stage }),
	setOffline: (offline: boolean) => set({ offline }),
	setPaused: (paused: boolean) => set({ paused }),
	setPublished: (published: boolean) => set({ published }),
	setStage: (stage: Stage) => set({ stage }),
};

export type ProtoActions = typeof actions;

export function useProtoConnect(): ProtoConnectState {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => state
	);
}

/** The rows a list shows, after the empty switch. */
export function visibleChats(s: ProtoConnectState): ProtoChat[] {
	return s.empty ? [] : s.chats;
}
