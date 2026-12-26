import type { IconName } from "@/components/shared/icon";

export type SignIn = "apple" | "google" | "email";

export type NameKind = "name" | "space";

export const ACCOUNT_COPY = {
	alert: {
		kept: "Everything stays in your account.",
		ok: "Log out",
		/** A chat message that won't be sent, or one they are still writing. */
		otherWords:
			"Some of what you wrote in chat is only on this phone. Signing out deletes it.",
		reminders: "Reminders stop on this phone until you sign back in.",
		title: "Log out?",
		/** Chat messages that are only on this phone. */
		unsent: (count: number) =>
			count === 1
				? "1 message hasn't sent yet. Signing out deletes it."
				: `${count} messages haven't sent yet. Signing out deletes them.`,
	},
	dialog: {
		cancel: "Cancel",
		name: {
			desc: "What Xolace calls you.",
			field: "Your name",
			title: "Your name",
		},
		reset: (companion: string) => `Reset to ${companion}`,
		save: "Save",
		space: {
			desc: (companion: string) =>
				`A soft label, just for you. It’s also the name of your Talk companion, ${companion} until you name it.`,
			field: "Name",
			title: "Your space",
		},
	},
	logOut: "Log out",
	logOutFailed: {
		description: "Please try again.",
		title: "Something went wrong",
	},
	logOutLink: "Privacy & Data",
	logOutNote: "To delete your account, go to ",
	/** Clerk's server hasn't heard of it yet. It goes on by itself (`signOutFully`). */
	logOutWaits: {
		description: "This finishes by itself once Xolace can be reached.",
		title: "Still logging you out",
	},
	manage: "Manage subscription",
	manageNote: {
		android:
			"Billing is with Google Play. Changing or cancelling happens there.",
		ios: "Billing is with Apple. Changing or cancelling happens there.",
	},
	names: "Names",
	namesNote:
		"Your name is what Xolace calls you. Your space’s name is just for you, and it’s also what your Talk companion is called.",
	outside: (label: string) => `${label}, opens outside Xolace`,
	plus: "Xolace+",
	restore: "Restore purchases",
	restoreNote: {
		android:
			"Already have Xolace+ on this Google account? This brings it back.",
		ios: "Already have Xolace+ on this Apple ID? This brings it back.",
	},
	restoring: "Restoring…",
	signedIn: {
		apple: "Signed in with Apple",
		email: "Signed in with email",
		google: "Signed in with Google",
	} satisfies Record<SignIn, string>,
	signedOut: "Signed out",
	signIn: "Sign-in",
	signInLoading: "Loading how you sign in",
	yourName: "Your name",
	yourSpace: "Your space",
} as const;

export const ACCOUNT_ICONS = {
	email: { android: "mail", ios: "envelope" },
	manage: { android: "auto_awesome", ios: "sparkle" },
	name: { android: "person", ios: "person" },
	restore: { android: "restore", ios: "arrow.counterclockwise" },
	space: { android: "home", ios: "house" },
} as const satisfies Record<string, IconName>;
