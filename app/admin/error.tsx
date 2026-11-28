"use client";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
export default function AdminError({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 p-8">
      <Alert variant="destructive">
        <AlertTitle>We couldn't load the workspace</AlertTitle>
        <AlertDescription>
          Check that Supabase is running and the latest migrations are applied.
          No changes were made by this failed read.
        </AlertDescription>
      </Alert>
      <Button className="self-start" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
