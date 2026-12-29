import { Section } from "@/features/credits/section";
import type { Published } from "./edit-form";

type Reactions = Published["reactions"];

/** How many kinds a row of the list shows. */
const IN_LIST = 5;

const Pill = ({ count, emoji }: Reactions[number]) => (
	<li className="whitespace-nowrap">
		<span className="me-1">{emoji}</span> {count.toLocaleString("en")}
	</li>
);

/** The most used, for a row of the list. */
export function TopReactions({ reactions }: { reactions: Reactions }) {
	if (reactions.length === 0) {
		return <span className="text-ink-muted">None yet</span>;
	}
	const more = reactions.length - IN_LIST;
	return (
		<ul className="flex max-w-60 flex-wrap gap-x-3 gap-y-1">
			{reactions.slice(0, IN_LIST).map((one) => (
				<Pill key={one.emoji} {...one} />
			))}
			{more > 0 ? <li className="text-ink-muted">+{more} more</li> : null}
		</ul>
	);
}

/** All of them, on the announcement's own page. Never who: nobody is told, staff neither. */
export function ReactionCounts({ reactions }: { reactions: Reactions }) {
	return (
		<Section title="Reactions">
			{reactions.length === 0 ? (
				<p className="text-ink-muted">No reactions yet</p>
			) : (
				<>
					<p className="text-ink-muted">Counts can be a few seconds behind.</p>
					<ul className="flex flex-wrap gap-x-4 gap-y-2">
						{reactions.map((one) => (
							<Pill key={one.emoji} {...one} />
						))}
					</ul>
				</>
			)}
		</Section>
	);
}
