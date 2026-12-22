import type { Metadata } from "next";

import { KIT_WEB } from "./copy";

const { description, title } = KIT_WEB.preview;
const image = {
	alt: "Xolace",
	height: 630,
	url: "/kit-preview.png",
	width: 1200,
};

/**
 * The same for every kit page, whatever it opens (#1194): a preview reaches
 * whole group chats and lock screens, so it never says which kit, what it's for
 * or that it closed. No page is indexed, a shelf kit's neither. `og:url` is left
 * out and links send no referrer, since the address holds the share id.
 */
export const kitMetadata: Metadata = {
	description,
	metadataBase: new URL("https://app.xolaceinc.com"),
	openGraph: { description, images: [image], siteName: "Xolace", title },
	referrer: "no-referrer",
	robots: { follow: false, index: false },
	title,
	twitter: { card: "summary_large_image", description, images: [image], title },
};
