/** Whether this build mounts Chat v1 in place of the Stream-era Connect and thread, until
 * v1 is Connect for everyone (`docs/plan/chat-v1.md` §8). */
export const CHAT_V1_MOUNTED = process.env.EXPO_PUBLIC_CHAT_V1 === "1";
