/** Every string on updating a kit to its maker's newer version (#1243). */
export const KIT_UPDATE = {
	badge: "Update",
	badgeLabel: (kit: string) => `Update ${kit}`,
	/** Counts, joined into one line: "2 changed, 1 new, 1 the maker dropped, kept for you". */
	changed: (n: number) => `${n} changed`,
	changedAgain: "It just changed again. Have another look.",
	done: "Kit updated",
	dropped: (n: number) => `${n} the maker dropped, kept for you`,
	edited: (n: number) => `${n} you made your own`,
	failed: "Couldn't update your kit. Try again.",
	/** Each item's tag, by what the update does to it. */
	item: {
		changed: "Changed",
		dropped: "No longer in the kit. You keep it.",
		edited: "You changed this one, so yours stays. The maker's now says:",
		new: "New",
	},
	loading: "Loading what's new",
	/** Only the kit's own words or cover are new. */
	namesOnly: "The items are the same. Its name, cover or words changed.",
	new: (n: number) => `${n} new`,
	none: "There's nothing to update right now",
	notNow: "Not now",
	takeMakers: "Use the maker's version",
	/** An item they changed that does something else now: their words stay, what it does is the maker's. */
	takes: {
		new: (action: string) =>
			`Keeps your words, takes the maker's new action: ${action}. The maker's now says:`,
		no_reach_out:
			"Keeps your words, but the maker took out who to reach. The maker's now says:",
		no_timer:
			"Keeps your words, but the maker took out its timer. The maker's now says:",
	},
	title: (kit: string) => `What's new in ${kit}`,
	update: "Update",
	updating: "Updating…",
} as const;
