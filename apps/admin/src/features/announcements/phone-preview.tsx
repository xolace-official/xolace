import { announcementRuns } from "@xolace/backend/shared";
import { Card, CardContent } from "@xolace/ui/components/card";
import { useId } from "react";
import type { Announcement } from "./announcement-draft";
import { LinkLines } from "./link-lines";

/** The card as the app draws it: the same title, line breaks and links. */
export function PhonePreview({ links, text, title }: Announcement) {
	const heading = useId();
	return (
		<section aria-labelledby={heading} className="flex flex-col gap-3">
			<h2 className="type-eyebrow text-ink-muted" id={heading}>
				On a phone
			</h2>
			<Card className="w-full max-w-90">
				<CardContent className="flex flex-col gap-1.5">
					{title ? (
						<p className="type-body-strong wrap-anywhere text-ink">{title}</p>
					) : null}
					{text ? (
						<p className="type-body wrap-anywhere whitespace-pre-wrap text-ink">
							{announcementRuns(text, links).map(({ at, link, words }) =>
								link ? (
									<span className="text-accent-foreground underline" key={at}>
										{words}
									</span>
								) : (
									words
								)
							)}
						</p>
					) : null}
					{title || text ? null : (
						<p className="type-body text-ink-muted">
							What you write shows here as people will see it.
						</p>
					)}
				</CardContent>
			</Card>
			{links.length > 0 ? (
				<div className="flex flex-col gap-1">
					<h3 className="type-small text-ink">Links here:</h3>
					<LinkLines links={links} text={text} />
				</div>
			) : null}
		</section>
	);
}
