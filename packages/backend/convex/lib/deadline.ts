export async function within<T>(
	work: Promise<T>,
	ms: number,
	fallback: () => T,
	abort?: AbortController
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<T>((resolve) => {
		timer = setTimeout(() => {
			abort?.abort();
			resolve(fallback());
		}, ms);
	});
	try {
		return await Promise.race([work, expired]);
	} finally {
		clearTimeout(timer);
	}
}
