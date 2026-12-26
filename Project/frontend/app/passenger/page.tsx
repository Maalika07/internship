import { redirect } from "next/navigation";

/**
 * The passenger portal lives at the site root; keep this route as a stable
 * link target for deep links and older bookmarks.
 */
export default function PassengerPortalRedirect() {
  redirect("/");
}
