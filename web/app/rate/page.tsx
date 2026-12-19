import { redirect } from "next/navigation";

/** Rating moved to the Gym tab. Old bookmarks land there. */
export default function RatePage() {
  redirect("/#gym");
}
