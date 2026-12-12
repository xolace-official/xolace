import type { RememberScreenData } from "@/features/remember/remember-data";
import {
	type ForgetId,
	type ItemId,
	type RememberList,
	sectionsOf,
} from "@/features/remember/remember-model";

const ignore = () => undefined;

export const REMEMBER_ACTIONS: RememberScreenData["actions"] = {
	cancelCorrect: ignore,
	confirm: ignore,
	decline: ignore,
	forget: ignore,
	openPrivacy: ignore,
	saveCorrect: ignore,
	setDraft: ignore,
	startCorrect: ignore,
	toggle: ignore,
	undo: ignore,
};

const id = (n: number) => `fixture-item-${n}` as ItemId;
type Item = RememberList["items"][number];
const item = (n: number, over: Partial<Item>): Item => ({
	correctable: true,
	group: "people",
	id: id(n),
	mark: "told",
	text: "",
	waiting: false,
	...over,
});

export const ITEMS: Item[] = [
	item(1, { text: "Their brother Kofi lives in Accra." }),
	item(2, {
		mark: "guess",
		text: "Their manager, Dana, is hard to read.",
		waiting: true,
	}),
	item(3, {
		correctable: false,
		group: "weighs",
		text: "Work has felt heavy since the reorg.",
	}),
	item(4, { group: "helps", text: "A walk before bed helps them settle." }),
	item(5, {
		group: "helps",
		mark: "guess",
		text: "Writing it down seems to help.",
		waiting: true,
	}),
];

type State = RememberScreenData["state"];

const IDLE = { busy: false, draft: "", editing: null, open: null } as const;

export const REMEMBER_LIST: State = {
	...IDLE,
	list: { forgotten: [], personalMemory: true, sections: sectionsOf(ITEMS) },
};

export const REMEMBER_GUESS_OPEN: State = { ...REMEMBER_LIST, open: id(2) };

export const REMEMBER_CORRECTING: State = {
	...REMEMBER_LIST,
	draft: "Their brother Kofi lives in Kumasi now.",
	editing: id(1),
	open: id(1),
};

export const REMEMBER_FORGOTTEN: State = {
	...IDLE,
	list: {
		forgotten: [
			{
				daysLeft: "6 days to undo",
				id: "fixture-forget-1" as ForgetId,
				text: "Their manager, Dana, is hard to read.",
			},
		],
		personalMemory: true,
		sections: sectionsOf(ITEMS.filter((i) => i.id !== id(2))),
	},
};

export const REMEMBER_EMPTY: State = {
	...IDLE,
	list: { forgotten: [], personalMemory: true, sections: [] },
};

export const REMEMBER_MEMORY_OFF: State = {
	...IDLE,
	list: { forgotten: [], personalMemory: false, sections: [] },
};

export const REMEMBER_LOADING: State = { ...IDLE, list: undefined };
