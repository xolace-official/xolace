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
	reachOut: (slot: string) => `Reach out: ${slot.toLowerCase()}`,
	team: "Xolace team",
	thingsToTry: (n: number) => `${n} ${n === 1 ? "thing" : "things"} to try`,
	timer: (minutes: number) => `${minutes}-minute timer`,
	vouched: "Vouched",
	vouchedByXolace: "vouched by Xolace",
	vouchedTitle: "Vouched by Xolace",
	vouchedWhy:
		"We know who made this. It's not a promise that it will work for you: only you can tell that.",
	withPartner: (name: string) => `With ${name}`,
	xolacer: (firstName: string) => `${firstName}, Xolacer`,
} as const;
