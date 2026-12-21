import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { NamedItem } from "./named-item";

afterEach(cleanup);

describe("NamedItem", () => {
	it("shows a kit's tool as a kit item, with no name", () => {
		render(<NamedItem item={{ kit: true }} />);

		expect(screen.getByText("A kit item")).toBeTruthy();
	});
});
