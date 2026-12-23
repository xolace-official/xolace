export const SUPPORT_KIT = {
	former: "A former maker",
	kind: {
		exercise: "Exercise",
		piece: "The maker's piece",
		plain: "Something to do",
		read: "Lantern read",
		reflection: "A reflection",
		track: "Track",
		vent: "A vent",
		xolacer: "A Xolacer",
	},
	/** How a remix names the original's maker: "by Ama", "by the Xolace team". */
	maker: {
		former: "a former maker",
		team: "the Xolace team",
	},
	openMakerHint: "Opens their profile",
	reachOut: (slot: string) => `Reach out: ${slot.toLowerCase()}`,
	remixedFrom: (kit: string, maker: string | null) =>
		maker ? `Remixed from ${kit} by ${maker}` : `Remixed from ${kit}`,
	/** The original is link-only, taken down or gone: neither name may show. */
	remixedFromAKit: "Remixed from a kit on Xolace",
	/** On every kit shared by link: Xolace hasn't read it (#1240). */
	sharedByLink: "Shared by link · not checked by Xolace",
	team: "Xolace team",
	thingsToTry: (n: number) => `${n} ${n === 1 ? "thing" : "things"} to try`,
	timer: (minutes: number) => `${minutes}-minute timer`,
	vouched: "Vouched",
	vouchedByXolace: "vouched by Xolace",
	vouchedHint: "Says what this means",
	vouchedTitle: "Vouched by Xolace",
	vouchedWhy:
		"We know who made this. It's not a promise that it will work for you: only you can tell that.",
	withPartner: (name: string) => `With ${name}`,
	xolacer: (firstName: string) => `${firstName}, Xolacer`,
} as const;
