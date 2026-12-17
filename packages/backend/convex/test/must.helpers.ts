/**
 * A value a test needs to exist: returns it narrowed, or fails the test naming
 * what was missing (in place of a `!` that fails later on a property read).
 */
export function must<T>(value: T | null | undefined, what = "value"): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what} to exist`);
	}
	return value;
}
