import type { RememberScreenData } from "@/features/remember/remember-data";
import {
	type DoNotRecordRow,
	type ForgetId,
	type ItemId,
	type RememberItem,
	sectionsOf,
} from "@/features/remember/remember-model";

const ignore = () => undefined;

export const REMEMBER_ACTIONS: RememberScreenData["actions"] = {
	cancelCorrect: ignore,
	clearDoNotRecord: ignore,
	confirm: ignore,
	decline: ignore,
	forget: ignore,
	loadMore: ignore,
	openPrivacy: ignore,
	openTopic: ignore,
	saveCorrect: ignore,
	setDraft: ignore,
	startCorrect: ignore,
	toggle: ignore,
	undo: ignore,
};

const id = (n: number) => `fixture-item-${n}` as ItemId;
type Item = RememberItem;
const item = (n: number, over: Partial<Item>): Item => ({
	correctable: true,
	group: "people",
	id: id(n),
	mark: "told",
	text: "",
	waiting: false,
	...over,
});

const ITEMS: Item[] = [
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

const DO_NOT_RECORD: DoNotRecordRow[] = [
	{
		createdAt: 2,
		id: "fixture-never-1" as DoNotRecordRow["id"],
		text: "my ex",
	},
	{
		createdAt: 1,
		id: "fixture-never-2" as DoNotRecordRow["id"],
		text: "My ex Jamie texted me again",
	},
];

const IDLE = { busy: false, draft: "", editing: null, open: null } as const;

export const REMEMBER_LIST: State = {
	...IDLE,
	list: {
		doNotRecord: [],
		forgotten: [],
		more: "done",
		personalMemory: true,
		sections: sectionsOf(ITEMS),
	},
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
		doNotRecord: [],
		forgotten: [
			{
				daysLeft: "6 days to undo",
				id: "fixture-forget-1" as ForgetId,
				text: "Their manager, Dana, is hard to read.",
			},
		],
		more: "done",
		personalMemory: true,
		sections: sectionsOf(ITEMS.filter((i) => i.id !== id(2))),
	},
};

export const REMEMBER_EMPTY: State = {
	...IDLE,
	list: {
		doNotRecord: [],
		forgotten: [],
		more: "done",
		personalMemory: true,
		sections: [],
	},
};

export const REMEMBER_MEMORY_OFF: State = {
	...IDLE,
	list: {
		doNotRecord: DO_NOT_RECORD,
		forgotten: [],
		more: "done",
		personalMemory: false,
		sections: [],
	},
};

export const REMEMBER_LOADING: State = { ...IDLE, list: undefined };

export const REMEMBER_DO_NOT_RECORD: State = {
	...REMEMBER_LIST,
	list: REMEMBER_LIST.list && {
		...REMEMBER_LIST.list,
		doNotRecord: DO_NOT_RECORD,
	},
};

/** More of their items on the server: Show more asks for them. */
export const REMEMBER_MORE: State = {
	...REMEMBER_LIST,
	list: REMEMBER_LIST.list && { ...REMEMBER_LIST.list, more: "more" },
};

/** The next page on its way. */
export const REMEMBER_LOADING_MORE: State = {
	...REMEMBER_LIST,
	list: REMEMBER_LIST.list && { ...REMEMBER_LIST.list, more: "loading" },
};
