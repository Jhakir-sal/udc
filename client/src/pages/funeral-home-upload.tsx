import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { Loader2 } from "lucide-react";
import { AuthPage } from "@/components/auth-page";
import { FileDrop } from "@/components/file-drop";
import { SubmitButton } from "@/components/signup-form";

const MAX_SIZE = 10 * 1024 * 1024;
const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export default function FuneralHomeUploadPage() {
  const [, params] = useRoute("/funeral-home-upload/:token");
  const token = params?.token;
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<"idle" | "uploading" | "success">("idle");
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => { document.head.removeChild(meta); };
  }, []);
  const { data, isLoading, isError } = useQuery<any>({
    queryKey: ["/api/funeral-home-upload", token],
    enabled: !!token,
    queryFn: async () => {
      const response = await fetch(`/api/funeral-home-upload/${token}`);
      if (!response.ok) throw new Error("This invitation is unavailable.");
      return response.json();
    },
  });

  const choose = (next: File) => {
    if (!TYPES.includes(next.type)) { setFile(null); return setError("Choose a PDF, JPEG, PNG or WebP file."); }
    if (next.size > MAX_SIZE) { setFile(null); return setError("The file must be 10 MB or smaller."); }
    setFile(next); setError("");
  };

  const submit = async () => {
    if (!file || !token) return;
    setError(""); setStatus("uploading"); setProgress(15);
    try {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/funeral-home-upload/${token}`);
      xhr.setRequestHeader("Content-Type", file.type);
      xhr.upload.onprogress = (event) => event.lengthComputable && setProgress(Math.max(15, Math.round((event.loaded / event.total) * 100)));
      await new Promise<void>((resolve, reject) => {
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) return resolve();
          let message = "Upload could not be completed. Please try again or contact the person who sent the invitation.";
          if (xhr.status >= 400 && xhr.status < 500) {
            try {
              const response = JSON.parse(xhr.responseText);
              if (typeof response.error === "string") message = response.error;
            } catch { /* Non-JSON response: keep the helpful default. */ }
          }
          reject(new Error(message));
        };
        xhr.onerror = () => reject(new Error("Upload could not be completed. Check your connection and try again."));
        xhr.send(file);
      });
      setProgress(100); setStatus("success");
    } catch (e: any) {
      setStatus("idle"); setProgress(0); setError(e.message || "Upload could not be completed. Please try again.");
    }
  };

  const invitationStatus = String(data?.status || "").toLowerCase();
  const unavailable = isError || ["expired", "revoked", "completed"].includes(invitationStatus);
  const aside = {
    title: "About this link",
    items: [
      "It was made for your funeral home only",
      "It works once, for a limited time",
      "Our care team reviews the document before doing anything else",
      <>Questions? Call <a href="tel:8885572083">888-557-2083</a></>,
    ],
  };

  if (status === "success") return (
    <AuthPage eyebrow="For funeral homes" heading={<>Document <em>received</em></>} aside={aside}
      lede="Thank you. Our care team will review it, and you can close this page.">{null}</AuthPage>
  );
  if (!isLoading && unavailable) return (
    <AuthPage eyebrow="For funeral homes" aside={aside}
      heading={invitationStatus === "completed" ? <>This link has <em>been used</em></> : <>This link is <em>unavailable</em></>}
      lede={invitationStatus === "completed"
        ? "We already have a document from this invitation. To send another, ask the person who invited you for a new link."
        : "It may have expired or been cancelled. Ask the person who invited you for a new link."}>{null}</AuthPage>
  );

  return (
    <AuthPage eyebrow="For funeral homes" heading={<>Secure certificate <em>upload</em></>} aside={aside}
      lede={<>{data?.funeralHomeName ? <><strong>{data.funeralHomeName}</strong> was</> : "Your funeral home was"} invited to send a death certificate for a Steps After Life case.</>}
      links={<p>By uploading, you confirm you're authorized to provide this document. Read our <a href="/legal/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</p>}>
      {isLoading ? <Loader2 className="h-6 w-6 animate-spin" role="status" aria-label="Checking your invitation" /> : (
        <form className="sal-auth-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <FileDrop id="funeral-upload" title="Drop the certificate here, or choose a file" hint="PDF, JPEG, PNG or WebP, up to 10 MB"
            accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onFile={choose} fileName={file?.name} testId="dropzone-funeral-upload"
            busy={status === "uploading" ? { title: "Uploading your document…", progress } : null} />
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
          <SubmitButton pending={status === "uploading"} pendingLabel="Uploading…" disabled={!file} data-testid="button-funeral-upload">Send certificate</SubmitButton>
        </form>
      )}
    </AuthPage>
  );
}
