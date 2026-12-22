/** What a maker can add, in the sheet's order. A piece for this kit joins with #1239. */
export const ADDABLE = [
	"own",
	"exercise",
	"vent",
	"reflection",
	"read",
	"xolacer",
] as const;
export type Addable = (typeof ADDABLE)[number];
