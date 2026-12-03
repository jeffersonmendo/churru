import { notFound } from "next/navigation";

/** Unmatched URLs must enter the localized root layout before rendering the 404. */
export default function UnmatchedPage() {
  notFound();
}
