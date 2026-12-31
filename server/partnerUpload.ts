import express, { type Express, type RequestHandler } from "express";

const MAX_BYTES = 20 * 1024 * 1024;
const WINDOW_MS = 15 * 60 * 1000;
const PER_ADDRESS = 10;
const TOTAL = 60;

const ascii = (bytes: Buffer, start: number, end: number) => bytes.subarray(start, end).toString("latin1");
const SIGNATURES: Record<string, (bytes: Buffer) => boolean> = {
  "application/pdf": (bytes) => ascii(bytes, 0, 1024).includes("%PDF-"),
  "image/jpeg": (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  "image/png": (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/gif": (bytes) => /^GIF8[79]a$/.test(ascii(bytes, 0, 6)),
  "image/webp": (bytes) => ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP",
};

type PartnerUploadStorage = {
  allocatePrivateObjectEntityPath(directory: string): string;
  writeObjectEntity(path: string, data: Buffer, contentType: string): Promise<void>;
};

/**
 * The partner portal is used without an account. Its documents go through the
 * server, which checks size, type and volume, so a signed-out visitor is never
 * given an address that writes to storage directly.
 */
export function registerPartnerUploadRoute(app: Express, storage: PartnerUploadStorage, now = Date.now): void {
  let windowStart = now();
  let total = 0;
  const counts = new Map<string, number>();

  const limit: RequestHandler = (req, res, next) => {
    if (now() - windowStart >= WINDOW_MS) {
      windowStart = now();
      total = 0;
      counts.clear();
    }
    const address = req.ip || "unknown";
    const used = counts.get(address) || 0;
    if (used >= PER_ADDRESS || total >= TOTAL) {
      res.set("Retry-After", String(Math.ceil((windowStart + WINDOW_MS - now()) / 1000)));
      return res.status(429).json({ error: "Too many uploads. Please wait a few minutes and try again." });
    }
    counts.set(address, used + 1);
    total++;
    next();
  };

  app.post(
    "/api/blockchain/upload",
    limit,
    express.raw({ type: Object.keys(SIGNATURES), limit: MAX_BYTES }),
    async (req, res) => {
      const contentType = (req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      const matches = SIGNATURES[contentType];
      if (!matches || !Buffer.isBuffer(req.body) || !matches(req.body)) {
        return res.status(400).json({ error: "Please upload a valid PDF, JPEG, PNG, GIF, or WebP file." });
      }
      try {
        const objectPath = storage.allocatePrivateObjectEntityPath("partner-uploads");
        await storage.writeObjectEntity(objectPath, req.body, contentType);
        return res.status(201).json({ objectPath });
      } catch {
        console.error("Partner document upload failed");
        return res.status(500).json({ error: "The file could not be saved. Please try again." });
      }
    },
  );
}
