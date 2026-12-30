/** A screen's `useNavigation`, for a test to open another one over it and come back. */
export function fakeScreen() {
	let focused = true;
	const onFocus = new Set<() => void>();
	return {
		addListener: (_event: string, then: () => void) => {
			onFocus.add(then);
			return () => {
				onFocus.delete(then);
			};
		},
		comeBack: () => {
			focused = true;
			for (const then of [...onFocus]) {
				then();
			}
		},
		isFocused: () => focused,
		/** As a tapped notification does. */
		openOver: () => {
			focused = false;
		},
	};
}
