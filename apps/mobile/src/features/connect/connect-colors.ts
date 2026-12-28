import { useTokenColors } from "@/lib/use-token-color";

const ART = [
	["connect-art-violet-from", "connect-art-violet-to"],
	["connect-art-teal-from", "connect-art-teal-to"],
	["connect-art-rose-from", "connect-art-rose-to"],
] as const;
const ALL = ART.flat();
const HASH_MUL = 31;

function artIndex(id: string): number {
	let h = 0;
	for (const ch of id) {
		h = (h * HASH_MUL + ch.charCodeAt(0)) % ART.length ** 4;
	}
	return h % ART.length;
}

export function useConnectColors() {
	const c = useTokenColors(ALL);
	const pairs = ART.map(
		(_, i) => [c[i * 2], c[i * 2 + 1]] as readonly [string, string]
	);
	return {
		art: (id: string) => pairs[artIndex(id)] ?? pairs[0],
	};
}
