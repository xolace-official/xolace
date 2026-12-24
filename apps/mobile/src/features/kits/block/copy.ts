/** Every string on blocking the person who made a kit (#1253). */
export const KIT_BLOCK = {
	ask: (name: string) => ({
		body: `You won't see ${name}'s kits on the shelf or from a link. Kits of theirs you installed stay yours. ${name} isn't told.`,
		cancel: "Cancel",
		confirm: "Block",
		title: `Block ${name}?`,
	}),
	done: (name: string) => `You won't see ${name}'s kits`,
	failed: "Couldn't change that. Try again.",
	menu: {
		block: (name: string) => `Block ${name}`,
		unblock: (name = "this maker") => `Unblock ${name}`,
	},
	/** Their maker can't be blocked now, such as a Xolacer since the page opened. */
	refused: "This maker can't be blocked",
	unblocked: (name?: string) =>
		`You'll see ${name ? `${name}'s` : "their"} kits again`,
	undo: "Undo",
	/** Says no more: an earlier block on them may still hide their kits. */
	undoDone: "Block undone",
} as const;
