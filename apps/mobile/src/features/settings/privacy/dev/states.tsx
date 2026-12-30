import type { DevState } from "@/dev/dev-state";
import {
	FixtureDeleteSheet,
	FixturePrivacy,
} from "@/features/settings/privacy/dev/fixture-privacy";
import {
	DELETE_ACCOUNT,
	DELETE_ACCOUNT_CHAT,
	DELETE_ACCOUNT_KIT_RECORD,
	DELETE_ACCOUNT_PLUS,
	DELETE_ACCOUNT_PLUS_LOADING,
	DELETE_ACCOUNT_SIGN_OUT_LEFT,
	DELETE_DATA,
	DELETE_DATA_APPEAL,
	DELETE_DATA_BUSY,
	DELETE_DATA_CHAT,
	PRIVACY_1_YEAR_ALERT,
	PRIVACY_6_MONTHS,
	PRIVACY_6_MONTHS_ALERT,
	PRIVACY_ALERT_CAPPED,
	PRIVACY_APP_LOCK_IMMEDIATELY,
	PRIVACY_APP_LOCK_ON,
	PRIVACY_APP_LOCK_UNAVAILABLE,
	PRIVACY_CHAT,
	PRIVACY_CHAT_OFFLINE,
	PRIVACY_LETTERS_ON,
	PRIVACY_LOADING,
	PRIVACY_MEMORY_OFF_SHARE_ON,
	PRIVACY_POLICY_OPEN,
	PRIVACY_TOP,
} from "@/features/settings/privacy/dev/fixtures";

const OPTIONS = { title: "Privacy & Data" };
const DATA_SHEET = { headerShown: false, title: "Delete all my data" };
const ACCOUNT_SHEET = { headerShown: false, title: "Delete account" };

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "privacy-top",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_TOP} />,
		title: "Privacy & Data (render 22)",
	},
	{
		id: "privacy-memory-off-share-on",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_MEMORY_OFF_SHARE_ON} />,
		title: "Privacy: memory off, sharing on (23)",
	},
	{
		id: "privacy-app-lock-on",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_APP_LOCK_ON} />,
		title: "Privacy: app lock on",
	},
	{
		id: "privacy-app-lock-immediately",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_APP_LOCK_IMMEDIATELY} />,
		title: "Privacy: app lock on, Immediately",
	},
	{
		id: "privacy-app-lock-unavailable",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_APP_LOCK_UNAVAILABLE} />,
		title: "Privacy: app lock unavailable, no phone passcode",
	},
	{
		id: "privacy-letters-on",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_LETTERS_ON} />,
		title: "Privacy: receiving letters (Letters, S20)",
	},
	{
		id: "privacy-chat",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_CHAT} />,
		title: "Privacy: read receipts, with Chat v1 on",
	},
	{
		id: "privacy-chat-offline",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_CHAT_OFFLINE} />,
		title: "Privacy: read receipts while Xolace can't be reached",
	},
	{
		id: "privacy-6-months-alert",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_6_MONTHS_ALERT} />,
		title: "Privacy: 6 months, 17 would go (24)",
	},
	{
		id: "privacy-1-year-alert",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_1_YEAR_ALERT} />,
		title: "Privacy: a year, 8 would go",
	},
	{
		id: "privacy-alert-capped",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_ALERT_CAPPED} />,
		title: "Privacy: more than 100 would go",
	},
	{
		id: "privacy-6-months-kept",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_6_MONTHS} />,
		title: "Privacy: after Delete them, 6 months (25)",
	},
	{
		id: "privacy-scrolled-6-months",
		options: OPTIONS,
		Screen: () => <FixturePrivacy scrolledToEnd state={PRIVACY_6_MONTHS} />,
		title: "Privacy: scrolled to Delete, 6 months (26)",
	},
	{
		id: "privacy-deleted",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_TOP} />,
		title:
			"Privacy: after deleting all data (28; no count, toast from the hook)",
	},
	{
		id: "privacy-policy",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_POLICY_OPEN} />,
		title: "Privacy: the privacy policy sheet",
	},
	{
		id: "privacy-loading",
		options: OPTIONS,
		Screen: () => <FixturePrivacy state={PRIVACY_LOADING} />,
		title: "Privacy while preferences load",
	},
	{
		id: "delete-data",
		options: DATA_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_DATA} />,
		title: "Delete all my data sheet (27)",
	},
	{
		id: "delete-data-appeal",
		options: DATA_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_DATA_APPEAL} />,
		title: "Delete all my data sheet, a kit getting another look",
	},
	{
		id: "delete-data-chat",
		options: DATA_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_DATA_CHAT} />,
		title: "Delete all my data sheet, with Chat v1 on",
	},
	{
		id: "delete-data-busy",
		options: DATA_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_DATA_BUSY} />,
		title: "Delete all my data: Deleting…",
	},
	{
		id: "delete-account",
		options: ACCOUNT_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_ACCOUNT} />,
		title: "Delete account sheet, free",
	},
	{
		id: "delete-account-kit-record",
		options: ACCOUNT_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_ACCOUNT_KIT_RECORD} />,
		title: "Delete account sheet, support kits on",
	},
	{
		id: "delete-account-chat",
		options: ACCOUNT_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_ACCOUNT_CHAT} />,
		title: "Delete account sheet, with Chat v1 on",
	},
	{
		id: "delete-account-plus",
		options: ACCOUNT_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_ACCOUNT_PLUS} />,
		title: "Delete account sheet on Xolace+ (29)",
	},
	{
		id: "delete-account-plus-loading",
		options: ACCOUNT_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_ACCOUNT_PLUS_LOADING} />,
		title: "Delete account sheet while Xolace+ loads: the billing line stays",
	},
	{
		id: "delete-account-sign-out-left",
		options: ACCOUNT_SHEET,
		Screen: () => <FixtureDeleteSheet state={DELETE_ACCOUNT_SIGN_OUT_LEFT} />,
		title: "Delete account: deleted, signing out failed",
	},
];
