/** The crisis help open inside a page: "I hear you", and the like (`use-holds-for-help.ts`). */
const open = new Set<symbol>();

export function addHelp(): () => void {
	const help = Symbol("help");
	open.add(help);
	return () => {
		open.delete(help);
	};
}

export const isHelpOpen = (): boolean => open.size > 0;
