/** A Markdown file as its text (`turbopack.rules` in `next.config.ts`). */
declare module "*.md" {
	const text: string;
	export default text;
}

/** The same in a test, which Vite reads. */
declare module "*.md?raw" {
	const text: string;
	export default text;
}
