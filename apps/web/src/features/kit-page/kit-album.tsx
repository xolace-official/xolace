import { BadgeCheck } from "lucide-react";
import type { ReactNode } from "react";

import { KIT_WEB } from "./copy";
import { KitCover } from "./kit-cover";
import { KitItem } from "./kit-item";
import {
	forLine,
	makerLine,
	needsLine,
	remixLine,
	vouchedMark,
} from "./kit-page-model";
import type { PublicKit, PublicKitMaker } from "./read-kit-page";

function MakerLine({ maker }: { maker: PublicKitMaker }) {
	const line = makerLine(maker);
	const mark = vouchedMark(maker);
	return line ? (
		<p className="type-body flex flex-wrap items-center gap-x-1.5 text-ink-muted">
			{line}
			{mark ? (
				<span className="flex items-center gap-1 text-lavender-text">
					<BadgeCheck aria-hidden className="size-4" />
					{mark}
				</span>
			) : null}
		</p>
	) : null;
}

/** A shelf kit in full, as the app's page shows it before it's added. */
export function KitAlbum({ add, kit }: { add: ReactNode; kit: PublicKit }) {
	const remix = remixLine(kit);
	return (
		<>
			<header className="flex flex-col items-center gap-2 text-center">
				<KitCover coverKey={kit.coverKey} />
				<h1 className="type-h1 text-balance">{kit.name}</h1>
				<MakerLine maker={kit.maker} />
				{remix ? <p className="type-caption text-ink-muted">{remix}</p> : null}
				<p className="type-small text-ink-muted">{needsLine(kit)}</p>
				<p className="type-body-lg text-balance">{forLine(kit.forWhen)}</p>
				<div className="mt-3">{add}</div>
			</header>
			<section className="flex flex-col gap-4">
				<div>
					<h2 className="type-h2">{KIT_WEB.whatYouGet.title}</h2>
					<p className="type-small text-ink-muted">{KIT_WEB.whatYouGet.line}</p>
				</div>
				<ul className="flex flex-col gap-4">
					{kit.items.map((item, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a read-only list that never reorders; items carry no id here.
						<KitItem item={item} key={at} />
					))}
				</ul>
			</section>
			{makerLine(kit.maker) ? (
				<section className="flex flex-col gap-1 rounded-lg bg-surface-sunken p-5">
					<h2 className="type-caption text-ink-muted">{KIT_WEB.madeBy}</h2>
					<MakerLine maker={kit.maker} />
					{vouchedMark(kit.maker) ? (
						<p className="type-small text-ink-muted">{KIT_WEB.vouchedWhy}</p>
					) : null}
				</section>
			) : null}
		</>
	);
}
