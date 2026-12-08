export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startNotificationRuntime } = await import(
      "./bot/notification-runtime"
    );
    startNotificationRuntime();
  }
}
