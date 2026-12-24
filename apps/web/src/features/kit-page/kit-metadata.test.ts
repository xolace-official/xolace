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
