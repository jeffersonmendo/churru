import Link from "next/link";
export default function TrackingNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-8">
      <h1 className="text-2xl font-semibold">
        This tracking link is unavailable
      </h1>
      <p className="text-muted-foreground">
        It may have expired or been revoked. No private order details are shown.
      </p>
      <Link href="/" className="underline">
        Back to Churru
      </Link>
    </main>
  );
}
