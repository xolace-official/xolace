import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@xolace/ui/components/avatar";
import { formatDateTime } from "@/features/credits/format";
import { Section } from "@/features/credits/section";
import { Words } from "./message-copy";
import type { Copy } from "./report-model";

/** A Xolacer's page as it was when someone reported them from it. */
export function PageCopy({ frozenAt, page }: Pick<Copy, "frozenAt" | "page">) {
	if (!page) {
		return null;
	}
	const { bio, name, photoUrl, specialties } = page;
	return (
		<Section title="Their page">
			<p className="text-ink-muted">As it was on {formatDateTime(frozenAt)}.</p>
			<div className="flex gap-4 rounded-lg border-2 border-line p-4">
				<Avatar size="lg">
					<AvatarImage alt="" src={photoUrl} />
					<AvatarFallback name={name} />
				</Avatar>
				<div className="flex min-w-0 flex-col gap-2">
					<strong className="wrap-anywhere text-ink" dir="auto">
						{name}
					</strong>
					<Words>{bio}</Words>
					<p className="type-small text-ink-muted">{specialties.join(", ")}</p>
				</div>
			</div>
		</Section>
	);
}
