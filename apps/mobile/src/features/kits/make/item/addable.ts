/** What a maker can add, in the sheet's order. */
export const ADDABLE = [
	"own",
	"exercise",
	"vent",
	"reflection",
	"read",
	"xolacer",
	"piece",
] as const;
export type Addable = (typeof ADDABLE)[number];
