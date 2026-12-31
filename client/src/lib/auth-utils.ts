export function isUnauthorizedError(error: Error): boolean {
  return /^401: .*Unauthorized/.test(error.message);
}

// Redirect to login with a toast notification
export function redirectToLogin(toast?: (options: { title: string; description: string; variant: string }) => void) {
  if (toast) {
    toast({
      title: "Unauthorized",
      description: "You are logged out. Logging in again...",
      variant: "destructive",
    });
  }
  setTimeout(() => {
    window.location.href = "/api/login";
  }, 500);
}

/** The server's own explanation, without the status code and JSON that apiRequest puts around it. */
export function serverMessage(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message : "";
  const body = text.match(/^\d{3}: ([\s\S]*)$/)?.[1];
  if (body === undefined) return text || fallback;
  try {
    const parsed = JSON.parse(body);
    const message = parsed?.error || parsed?.message;
    return typeof message === "string" && message ? message : fallback;
  } catch {
    return fallback;
  }
}
