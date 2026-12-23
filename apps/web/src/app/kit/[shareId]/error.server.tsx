"use client";

import { Button } from "@xolace/ui/components/button";

import { KIT_WEB } from "@/features/kit-page/copy";
import { KitFrame } from "@/features/kit-page/kit-frame";
import { KitNotice } from "@/features/kit-page/kit-notice";

/** The read failed, which is not a closed link: say so, and offer another go. */
export default function KitPageError({ retry }: { retry: () => void }) {
	return (
		<KitFrame>
			<KitNotice title={KIT_WEB.failed.title}>
				<Button onClick={() => retry()}>{KIT_WEB.failed.retry}</Button>
			</KitNotice>
		</KitFrame>
	);
}
