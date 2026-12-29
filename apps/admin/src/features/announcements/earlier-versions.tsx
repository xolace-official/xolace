import { formatDateTime } from "@/features/credits/format";
import { Section } from "@/features/credits/section";
import type { Published } from "./edit-form";
import { LinkLines } from "./link-lines";

/** What it said before each edit, the newest first. Each opens, as there can be 50 long ones. */
export function EarlierVersions({
	versions,
}: {
	versions: Published["earlier"];
}) {
	return (
		<Section title="Earlier versions">
			<p className="text-ink-muted">
				Staff only. Each is kept for 30 days after it was replaced, up to the
				last 50.
			</p>
			{versions.length === 0 ? (
				<p className="text-ink-muted">No earlier versions</p>
			) : (
				<ul className="flex max-w-xl flex-col gap-3">
					{versions.map(({ at, by, links, replacedAt, text, title }) => (
						<li key={replacedAt}>
							<details>
								<summary className="cursor-pointer">
									By <code>{by}</code>, {formatDateTime(at)}. Replaced{" "}
									{formatDateTime(replacedAt)}.
								</summary>
								<div className="flex flex-col gap-1 py-3">
									{title ? (
										<strong className="wrap-anywhere text-ink">{title}</strong>
									) : null}
									<p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
									<LinkLines links={links} text={text} />
								</div>
							</details>
						</li>
					))}
				</ul>
			)}
		</Section>
	);
}
