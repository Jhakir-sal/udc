import type { RequestHandler } from "express";

/** Removes the port from "203.0.113.7:51234" or "[2001:db8::1]:443". */
export function withoutPort(address: string): string {
  const value = address.trim();
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(value)) return value.slice(0, value.lastIndexOf(":"));
  return value.match(/^\[(.+)\](?::\d+)?$/)?.[1] ?? value;
}

/**
 * Azure App Service adds the caller's port to X-Forwarded-For, and the port
 * changes with every connection. Without this, req.ip would make each attempt
 * look like a new caller and per-address limits would never be reached.
 */
export const normalizeForwardedAddress: RequestHandler = (req, _res, next) => {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    req.headers["x-forwarded-for"] = String(forwarded).split(",").map(withoutPort).join(", ");
  }
  next();
};
