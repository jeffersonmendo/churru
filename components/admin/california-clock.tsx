"use client";

import { useEffect, useState } from "react";

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

export function CaliforniaClock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <time
      className="hidden text-sm tabular-nums text-muted-foreground sm:block"
      dateTime={now?.toISOString()}
      aria-label="Current date and time in California"
    >
      {now ? formatter.format(now) : "--:--"}
    </time>
  );
}
