import { GIFT_LINK } from "@/features/gifts/link/gift-link-model";
import { KIT_LINK } from "@/features/kits/link/kit-link-model";
import type { LinkKind } from "@/lib/pending-links/pending-link-model";

/**
 * Every kind of link that waits on the device until someone can open it
 * (`src/lib/pending-links`): `+native-intent` routes them, and Play's install
 * referrer is read once for all of them. A new kind adds its entry here and its
 * own host in `hosts.ts`. The first kind that reads a link takes it, and when
 * several kinds wait at once, they open one at a time in this order.
 */
export const LINK_KINDS: readonly LinkKind[] = [GIFT_LINK, KIT_LINK];
