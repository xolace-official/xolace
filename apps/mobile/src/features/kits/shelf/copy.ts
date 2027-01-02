/** Every string on the kits shelf (#1192, #1237). The team writes the season's title and the needs. */
export const KIT_SHELF = {
	all: "All",
	/** On a Xolacer's profile (#1246). */
	byXolacer: "Their kits",
	closed: "Kits aren't available right now",
	empty: { body: "Check back soon.", title: "No kits here yet" },
	filter: "Kits for",
	loading: "Loading kits",
	/** A card's long-press menu. */
	peek: { add: "Add to my kits" },
	rails: {
		fromStudents: {
			title: "From students",
			why: "Made by people on campus, read by Xolace first",
		},
		fromXolacersAndPartners: { title: "From Xolacers and partners" },
		newest: { title: "New on the shelf" },
		season: { why: "Picked by the Xolace team" },
	},
	title: "Kits",
} as const;
