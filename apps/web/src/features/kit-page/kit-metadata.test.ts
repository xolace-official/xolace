import { expect, test, vi } from "vitest";

import { metadata } from "@/app/kit/[shareId]/page.server";

// Only a Next build has the font loader.
vi.mock("next/font/google", () => {
	const font = () => ({ variable: "" });
	return { Nunito: font, Space_Grotesk: font };
});

test("no kit page is indexed", () => {
	expect(metadata.robots).toEqual({ follow: false, index: false });
});

test("a kit link previews as any kit's would, in every chat app", () => {
	for (const preview of [metadata.openGraph, metadata.twitter]) {
		expect(preview).toMatchObject({
			images: [{ url: "/kit-preview.png" }],
			title: "A support kit on Xolace",
		});
	}
	expect(metadata.title).toBe("A support kit on Xolace");
	expect(metadata.openGraph).not.toHaveProperty("url");
});
