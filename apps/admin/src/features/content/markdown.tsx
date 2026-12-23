import { cn } from "@xolace/ui/lib/utils";
import type { Components } from "react-markdown";

/** Our type scale on GFM output; no typography plugin. */
export const MARKDOWN: Components = {
	a: ({ node: _node, ...props }) => (
		<a className="text-sky-text underline underline-offset-4" {...props} />
	),
	blockquote: ({ node: _node, ...props }) => (
		<blockquote
			className="border-lavender border-l-4 pl-4 text-ink-muted italic"
			{...props}
		/>
	),
	h1: ({ node: _node, ...props }) => <h2 className="type-h2 mt-8" {...props} />,
	h2: ({ node: _node, ...props }) => <h2 className="type-h2 mt-8" {...props} />,
	h3: ({ node: _node, ...props }) => <h3 className="type-h3 mt-6" {...props} />,
	hr: () => <hr className="my-6 border-line border-t-2" />,
	// Images show as a labelled box, so a missing alt is obvious; the app renders the real image.
	img: ({ alt, src }) => (
		<span
			className={cn(
				"type-small flex flex-col gap-1 rounded-lg border-2 border-dashed p-4",
				alt
					? "border-line text-ink-muted"
					: "border-coral bg-coral-soft text-coral-text"
			)}
		>
			<span className="font-semibold">{alt || "Missing alt text"}</span>
			<span className="truncate">{typeof src === "string" ? src : ""}</span>
		</span>
	),
	li: ({ node: _node, ...props }) => <li className="pl-1" {...props} />,
	ol: ({ node: _node, ...props }) => (
		<ol className="flex list-decimal flex-col gap-1 pl-6" {...props} />
	),
	p: ({ node: _node, ...props }) => <p {...props} />,
	strong: ({ node: _node, ...props }) => (
		<strong className="font-bold text-ink" {...props} />
	),
	table: ({ node: _node, ...props }) => (
		<div className="overflow-x-auto">
			<table className="w-full border-collapse text-left" {...props} />
		</div>
	),
	td: ({ node: _node, ...props }) => (
		<td className="border border-line p-3 align-top" {...props} />
	),
	th: ({ node: _node, ...props }) => (
		<th className="border border-line p-3 text-ink" {...props} />
	),
	ul: ({ node: _node, ...props }) => (
		<ul className="flex list-disc flex-col gap-1 pl-6" {...props} />
	),
};
