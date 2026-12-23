import { AddToXolace } from "./add-to-xolace";
import { KIT_WEB } from "./copy";
import { KitAlbum } from "./kit-album";
import { KitFrame } from "./kit-frame";
import { KitNotice } from "./kit-notice";
import { KitPageViewed } from "./kit-page-viewed";
import type { Platform } from "./platform";
import type { PublicKitPage } from "./read-kit-page";
import { ReportForm } from "./report-form";

/**
 * A kit's public page: a shelf kit in full, a card that says nothing of a
 * link-only kit, or one line for a link that opens nothing.
 */
export function KitPage({
	page,
	platform,
	shareId,
}: {
	page: PublicKitPage;
	platform: Platform;
	shareId: string;
}) {
	if (page.kind === "closed") {
		return (
			<KitFrame>
				<KitNotice title={KIT_WEB.closed} />
			</KitFrame>
		);
	}
	const add = (
		<AddToXolace
			kitSource={page.kind}
			serverPlatform={platform}
			shareId={shareId}
		/>
	);
	return (
		<KitFrame report={<ReportForm shareId={shareId} />}>
			<KitPageViewed kitSource={page.kind} />
			{page.kind === "shelf" ? (
				<KitAlbum add={add} kit={page.kit} />
			) : (
				<KitNotice title={KIT_WEB.linkOnly.title}>
					<p className="type-body text-ink-muted">{KIT_WEB.linkOnly.line}</p>
					{add}
					<p className="type-small text-ink-muted">
						{KIT_WEB.linkOnly.unchecked}
					</p>
				</KitNotice>
			)}
		</KitFrame>
	);
}
