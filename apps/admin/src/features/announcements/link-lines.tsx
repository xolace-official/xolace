import type { Link } from "./announcement-draft";

/** Where each link goes, written out: the words alone can say anything. */
export function LinkLines({ links, text }: { links: Link[]; text: string }) {
	return (
		<ul className="type-small flex flex-col gap-1 text-ink-muted">
			{links.map(({ end, start, url }) => (
				<li className="wrap-anywhere" key={start}>
					{text.slice(start, end)} opens{" "}
					<code className="break-all">{url}</code>
				</li>
			))}
		</ul>
	);
}
