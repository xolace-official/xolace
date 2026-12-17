/** Forces `navigator.onLine` to true: Clerk gates JWT refresh on it and Hermes can define it
 * `false` (`clerk_offline`). Runs before `@clerk/expo`. */
try {
	if (typeof navigator !== "undefined" && navigator.onLine !== true) {
		Object.defineProperty(navigator, "onLine", {
			configurable: true,
			get: () => true,
		});
	}
} catch {
	// A navigator that refuses the override keeps its own value; nothing else to try.
}
