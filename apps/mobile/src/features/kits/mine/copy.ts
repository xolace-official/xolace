/** Every string on "Your kits". */
export const YOUR_KITS = {
	closed: "Kits aren't available right now",
	empty: { body: "Kits you add show up here.", title: "No kits added yet" },
	find: "Find a kit",
	/** Its numbers show for the first time (#1254); a tap opens it. */
	firstNumbers: (kit: string) => `You can now see how ${kit} is going.`,
	installed: "Installed",
	loading: "Loading your kits",
	made: "Kits you made",
	/** The permanent way into making one (#1239), once the offer has gone. */
	make: "Make a kit",
	/** Over the notes on kits of theirs: each shows until they leave the screen. */
	news: "Since you last looked",
	/** A made kit's numbers, after where it stands (#1254). */
	numbers: {
		added: (people: string) => `${people} people added it`,
		asOf: "as of Monday",
		helped: (tenths: number) => `About ${tenths} in 10 say it helped`,
	},
	/** On a note a tap opens the kit from. */
	open: "Open",
	/** Kits others made from theirs are on the shelf now (#1196): never who. */
	remixed: (kit: string, times: number) =>
		times === 1
			? `Someone made their own kit from ${kit}, and it's on the shelf.`
			: `${times} more kits made from ${kit} are on the shelf.`,
	/** The team decided on a kit of theirs (#1244); why follows. */
	reviewed: {
		appeal_rejected: (kit: string) =>
			`We looked at ${kit} again. Our answer stays the same.`,
		approved: (kit: string) => `${kit} is on the shelf.`,
		changes_asked: (kit: string) => `We asked for a change to ${kit}.`,
		content_changes_asked: (kit: string) =>
			`Something in ${kit} is gone. We asked for a change.`,
		/** To someone who has it (#1248): never why, nor which item. */
		copy_item_taken_down: (kit: string) =>
			`Something in ${kit} isn't on Xolace anymore, so it's gone from your copy.`,
		copy_taken_down: (kit: string) =>
			`${kit} isn't on Xolace anymore, so it's gone from your kits.`,
		delisted: (kit: string) => `We took ${kit} off the shelf.`,
		delisted_by_report: (kit: string) =>
			`${kit} is off the shelf while we look at a report.`,
		item_taken_down: (kit: string, item?: string) =>
			`We took ${item ? `“${item}”` : "one item"} out of ${kit}.`,
		link_rejected: (kit: string) => `${kit}'s link stays closed.`,
		rejected: (kit: string) => `${kit} isn't going on the shelf.`,
		relisted: (kit: string) => `${kit} is back.`,
		/** To someone who reported it: never what came of it, or whose it is. */
		report_looked_at: (kit: string) =>
			`You reported ${kit}. We've looked at this. Thank you.`,
		submissions_paused: () =>
			"Your shelf submissions are paused. The kits you have stay yours.",
		taken_down: (kit: string) => `We took ${kit} down.`,
		update_approved: (kit: string) =>
			`Your new version of ${kit} is on the shelf.`,
		update_changes_asked: (kit: string) =>
			`We asked for a change to your new version of ${kit}.`,
		update_rejected: (kit: string) =>
			`Your new version of ${kit} isn't going up. The one before stays.`,
	},
	/** Where a made kit stands, by the server's `state`; one it doesn't know shows none. */
	state: {
		appeal: "Getting another look",
		changes_asked: "Changes asked for",
		content_gone: "Closed: nothing in it opens",
		delisted: "Off the shelf",
		draft: "Draft",
		in_review: "In review",
		link_only: "Shared by link",
		listed: "On the shelf",
		rejected: "Not on the shelf",
		taken_back: "Taken back",
		taken_down: "Taken down",
		update_in_review: "New version in review",
		withdrawn: "Not shared anymore",
	},
	/** The same numbers as figures, each over what it counts. */
	stats: {
		added: "people added it",
		helped: "say it helped",
		tenths: (tenths: number) => `${tenths} in 10`,
	},
	title: "Your kits",
} as const;
