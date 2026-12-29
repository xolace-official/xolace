/** `message` signed with `key` (HMAC, SHA-256), in hex. */
export async function hmacHex(key: string, message: string): Promise<string> {
	const encoder = new TextEncoder();
	const cryptoKey = await crypto.subtle.importKey(
		"raw",
		encoder.encode(key),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		cryptoKey,
		encoder.encode(message)
	);
	return Array.from(new Uint8Array(signature), (b) =>
		b.toString(16).padStart(2, "0")
	).join("");
}
