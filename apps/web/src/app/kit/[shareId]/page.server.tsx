import { headers } from "next/headers";

import { kitMetadata } from "@/features/kit-page/kit-metadata";
import { KitPage } from "@/features/kit-page/kit-page";
import { platformOf } from "@/features/kit-page/platform";
import { readKitPage } from "@/features/kit-page/read-kit-page";

export const metadata = kitMetadata;

/**
 * `https://app.xolaceinc.com/kit/<share id>`, where a shared kit's link lands
 * without the app (ADR 0014). `.server.tsx`: the desktop's static export leaves
 * it out (`server-build.config.ts`).
 */
export default async function Page({
	params,
}: {
	params: Promise<{ shareId: string }>;
}) {
	// As the app reads a link: capitals open the same kit.
	const shareId = (await params).shareId.toLowerCase();
	const [page, requestHeaders] = await Promise.all([
		readKitPage(shareId),
		headers(),
	]);
	return (
		<KitPage
			page={page}
			platform={platformOf(requestHeaders.get("user-agent") ?? "")}
			shareId={shareId}
		/>
	);
}
