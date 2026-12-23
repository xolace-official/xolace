import { KIT_REVIEW } from "@xolace/backend/shared";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MARKDOWN } from "@/features/content/markdown";
import { KitHeader } from "../kit-header";

/**
 * `/kits/rules`: what every kit is reviewed against (#1193), as
 * `docs/support-kits/review-rules.md` has it. `asked` is the version the link
 * named: a decision made on older rules says that these aren't the ones it used.
 */
export function RulesScreen({
	asked,
	markdown,
}: {
	asked?: string;
	markdown: string;
}) {
	const { rulesVersion } = KIT_REVIEW;
	return (
		<>
			<KitHeader
				from={{ href: "/kits/queue", label: "Queue" }}
				title={`Review rules, version ${rulesVersion}`}
			/>
			{asked && asked !== rulesVersion ? (
				<p className="mb-6" role="status">
					That decision used version {asked}. These are the rules now; the older
					ones are in the history of docs/support-kits/review-rules.md.
				</p>
			) : null}
			<div className="type-body flex max-w-4xl flex-col gap-4 text-ink">
				<Markdown
					components={{ ...MARKDOWN, h1: () => null }}
					remarkPlugins={[remarkGfm]}
				>
					{markdown}
				</Markdown>
			</div>
		</>
	);
}
