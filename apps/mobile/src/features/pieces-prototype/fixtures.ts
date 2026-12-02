// PROTOTYPE (#987): in-memory pieces, no backend.

export type ProtoPiece = {
	id: string;
	title: string;
	description: string;
	length: string;
	made: string;
	lyrics: boolean;
	making?: boolean;
	status?: "waiting" | "making" | "ready" | "failed";
	/** Two theme tokens for the cover's wash. */
	wash: readonly [string, string];
};

export const PIECES: readonly ProtoPiece[] = [
	{
		description: "Something slow for the walk home after a long shift",
		id: "p1",
		length: "",
		lyrics: false,
		made: "Now",
		making: true,
		title: "Making your piece…",
		wash: ["browse-music", "accent"],
	},
	{
		description: "Soft piano, rain on a window, nothing asking anything of me",
		id: "p2",
		length: "2:30",
		lyrics: false,
		made: "Yesterday",
		title: "Heavy Night, Soft Keys",
		wash: ["browse-music", "browse-topics"],
	},
	{
		description: "A warm folk song about starting over, my own words",
		id: "p3",
		length: "3:05",
		lyrics: true,
		made: "Mon",
		title: "Kept the Light On",
		wash: ["browse-audio", "accent"],
	},
	{
		description: "Low hum and long breaths, for falling asleep",
		id: "p4",
		length: "4:00",
		lyrics: false,
		made: "Nov 28",
		title: "Small Hours",
		wash: ["browse-topics", "browse-audio"],
	},
];

export const COPY = {
	allTitle: "Your pieces",
	composer: "The composer",
	composerBody:
		"Placeholder. The composer is its own ticket: describe what you want to hear, add lyrics or keep it instrumental, see the price, then make it.",
	describe: "What do you want to hear?",
	emptyBody: "Describe a feeling or a moment and Xolace makes music for it.",
	emptyTitle: "Music that's yours",
	generate: "Make it · 270 credits",
	make: "Make a piece",
	makeBody: "Music from your own words. Only you hear it.",
	onlyYou: "Only you hear these",
	seeAll: "See all",
	withLyrics: "With lyrics",
};
