import { describe, expect, it } from "vitest";
import { FONTS } from "@/design/type";
import { resolveFace } from "./app-text-face";

describe("AppText faces", () => {
	it("turns weight and italic into role classes", () => {
		expect(resolveFace("body", "semibold", false, undefined).roleClass).toBe(
			"font-semibold"
		);
		expect(resolveFace("body", undefined, true, undefined).roleClass).toBe(
			"font-italic"
		);
		expect(resolveFace("body", "medium", true, undefined).roleClass).toBe(
			"font-italic-medium"
		);
		expect(resolveFace("tab", "semibold", false, undefined).roleClass).toBe(
			undefined
		);
	});

	it("never passes a numeric fontWeight or fontStyle on: they become roles", () => {
		const face = resolveFace("callout", undefined, false, {
			color: "red",
			fontStyle: "italic",
			fontWeight: "600",
		});
		expect(face.roleClass).toBe("font-italic-medium");
		expect(face.style).toEqual({ color: "red" });
		expect(
			resolveFace("body", undefined, false, { fontWeight: "bold" }).roleClass
		).toBe("font-bold");
		expect(
			resolveFace("body", undefined, false, { fontWeight: "300" }).roleClass
		).toBe(undefined);
	});

	it("keeps a fixed face in style, without weight or style", () => {
		const face = resolveFace("body", "bold", true, {
			fontFamily: FONTS.mirror,
			fontWeight: "700",
		});
		expect(face).toEqual({ style: { fontFamily: FONTS.mirror } });
		expect(
			resolveFace("callout", undefined, false, { fontFamily: "Poppins-Medium" })
				.style
		).toEqual({ fontFamily: "Poppins-Medium" });
	});
});
