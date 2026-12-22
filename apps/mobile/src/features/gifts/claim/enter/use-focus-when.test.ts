import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useFocusWhen } from "./use-focus-when";

/** The field attached to its ref, as the text input does while it mounts. */
function mountField(on: boolean) {
	const focus = vi.fn();
	const field = renderHook((isOn: boolean) => {
		const ref = useFocusWhen<{ focus: () => void }>(isOn);
		ref.current = { focus };
	}, on);
	return { field, focus };
}

describe("a field that focuses once the caller knows", () => {
	it("focuses once when told later, and leaves the first focus to autoFocus", () => {
		const { field, focus } = mountField(false);
		expect(focus).not.toHaveBeenCalled();
		field.rerender(true);
		field.rerender(true);
		expect(focus).toHaveBeenCalledTimes(1);
		field.unmount();

		const mountedOn = mountField(true);
		expect(mountedOn.focus).not.toHaveBeenCalled();
		mountedOn.field.unmount();
	});
});
