import type { DeleteSheet } from "@/features/settings/privacy/delete/delete-sheet-data";
import type { Privacy } from "@/features/settings/privacy/privacy-data";
import type { PastRetention } from "@/features/settings/privacy/privacy-model";

const ignore = () => undefined;

export const PRIVACY_ACTIONS: Privacy["actions"] = {
	cancelRetention: ignore,
	closePolicy: ignore,
	confirmRetention: ignore,
	openCopy: ignore,
	openDelete: ignore,
	openPolicy: ignore,
	openRemember: ignore,
	pickAppLockTimeout: ignore,
	pickRetention: ignore,
	setAppLock: ignore,
	setMemory: ignore,
	setReadReceipts: ignore,
	setReceiveLetters: ignore,
	setShare: ignore,
	setSuggestFromKits: ignore,
};

type State = Privacy["state"];

const PAST_6_MONTHS: PastRetention = { capped: false, count: 17 };
const PAST_1_YEAR: PastRetention = { capped: false, count: 8 };
const PAST_CAPPED: PastRetention = { capped: true, count: 100 };

export const PRIVACY_TOP: State = {
	appLock: { available: true, on: false, timeout: "1_minute" },
	applying: false,
	guessesToCheck: 2,
	holdsKits: true,
	loading: false,
	memory: true,
	past: null,
	pending: null,
	policyOpen: false,
	readReceipts: null,
	receiveLetters: false,
	retention: "indefinite",
	share: false,
	suggest: true,
};

export const PRIVACY_MEMORY_OFF_SHARE_ON: State = {
	...PRIVACY_TOP,
	memory: false,
	share: true,
};

export const PRIVACY_6_MONTHS_ALERT: State = {
	...PRIVACY_TOP,
	past: PAST_6_MONTHS,
	pending: "6_months",
};

export const PRIVACY_1_YEAR_ALERT: State = {
	...PRIVACY_TOP,
	past: PAST_1_YEAR,
	pending: "1_year",
};

export const PRIVACY_ALERT_CAPPED: State = {
	...PRIVACY_TOP,
	past: PAST_CAPPED,
	pending: "6_months",
};

export const PRIVACY_LETTERS_ON: State = {
	...PRIVACY_TOP,
	receiveLetters: true,
};

export const PRIVACY_CHAT: State = {
	...PRIVACY_TOP,
	readReceipts: { disabled: false, on: true },
};

export const PRIVACY_CHAT_OFFLINE: State = {
	...PRIVACY_TOP,
	readReceipts: { disabled: true, needs: "Needs a connection", on: true },
};

export const PRIVACY_6_MONTHS: State = {
	...PRIVACY_TOP,
	retention: "6_months",
};

export const PRIVACY_POLICY_OPEN: State = { ...PRIVACY_TOP, policyOpen: true };

export const PRIVACY_APP_LOCK_ON: State = {
	...PRIVACY_TOP,
	appLock: { available: true, on: true, timeout: "1_minute" },
};

export const PRIVACY_APP_LOCK_IMMEDIATELY: State = {
	...PRIVACY_TOP,
	appLock: { available: true, on: true, timeout: "immediately" },
};

export const PRIVACY_APP_LOCK_UNAVAILABLE: State = {
	...PRIVACY_TOP,
	appLock: { available: false, on: false, timeout: "1_minute" },
};

export const PRIVACY_LOADING: State = { ...PRIVACY_TOP, loading: true };

export const DELETE_ACTIONS: DeleteSheet["actions"] = {
	confirm: ignore,
	keep: ignore,
};

type Sheet = DeleteSheet["state"];

export const DELETE_DATA: Sheet = {
	busy: false,
	chat: false,
	deleted: false,
	kind: "data",
	kits: { record: false, waiting: null },
	plus: "free",
};
export const DELETE_DATA_BUSY: Sheet = { ...DELETE_DATA, busy: true };
export const DELETE_ACCOUNT: Sheet = {
	busy: false,
	chat: false,
	deleted: false,
	kind: "account",
	kits: { record: false, waiting: null },
	plus: "free",
};
export const DELETE_DATA_APPEAL: Sheet = {
	...DELETE_DATA,
	kits: { record: true, waiting: "appeal" },
};
export const DELETE_ACCOUNT_KIT_RECORD: Sheet = {
	...DELETE_ACCOUNT,
	kits: { record: true, waiting: null },
};
export const DELETE_ACCOUNT_CHAT: Sheet = { ...DELETE_ACCOUNT, chat: true };
export const DELETE_DATA_CHAT: Sheet = { ...DELETE_DATA, chat: true };
export const DELETE_ACCOUNT_PLUS: Sheet = { ...DELETE_ACCOUNT, plus: "plus" };
export const DELETE_ACCOUNT_PLUS_LOADING: Sheet = {
	...DELETE_ACCOUNT,
	plus: "loading",
};
export const DELETE_ACCOUNT_SIGN_OUT_LEFT: Sheet = {
	...DELETE_ACCOUNT,
	deleted: true,
};
