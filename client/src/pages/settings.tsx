import { useRef, useState } from "react";
import { AppFormPage } from "@/components/auth-page";
import { CodeInput, PhoneField } from "@/components/signup-form";
import { serverMessage } from "@/lib/auth-utils";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FAMILY_DOCUMENT_TYPES } from "@shared/schema";
import { Skeleton } from "@/components/ui/skeleton";
import { ExternalLink, Loader2, Trash2, Upload } from "lucide-react";

type PhoneStep = "idle" | "enter" | "verify";

export default function SettingsPage() {
  const { user } = useAuth();
  const staffMfaRequired = user?.role === "admin" || user?.role === "funeral_home";
  const { toast } = useToast();
  const [phoneStep, setPhoneStep] = useState<PhoneStep>("idle");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [removingDocId, setRemovingDocId] = useState<string | null>(null);

  const securityQuery = useQuery({
    queryKey: ["/api/user/security"],
  });

  const uploadInput = useRef<HTMLInputElement>(null);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [docType, setDocType] = useState("other");
  const [selectedCertificateId, setSelectedCertificateId] = useState("");
  const certificatesQuery = useQuery<any[]>({ queryKey: ["/api/certificates"], enabled: user?.role === "user" });

  const myDocsQuery = useQuery<any[]>({
    queryKey: ["/api/family-documents"],
    enabled: user?.role === "user",
    refetchInterval: (query) =>
      (query.state.data as any[] | undefined)?.some((doc) => doc.analysis?.status === "pending")
        ? 5000
        : false,
  });

  const updateSuggestionMutation = useMutation({
    mutationFn: async ({ id, category, status }: { id: string; category?: string; status?: "dismissed" }) =>
      (await apiRequest("PATCH", `/api/family-document-suggestions/${id}`, { category, status })).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/family-documents"] }),
    onError: (error: any) => toast({ title: "Could not update suggestion", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" }),
  });
  const confirmSuggestionMutation = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/family-document-suggestions/${id}/confirm`, {})).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family-documents"] });
      queryClient.invalidateQueries({ queryKey: ["/api/accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      toast({ title: "Account added for review", description: "The suggestion was added as an account. Your concierge team still needs to review any action." });
    },
    onError: (error: any) => toast({ title: "Could not confirm suggestion", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" }),
  });
  const retryAnalysisMutation = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/family-documents/${id}/analyze`, {})).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/family-documents"] }),
    onError: (error: any) => toast({ title: "Could not retry scan", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" }),
  });

  const handleDocUpload = async (files: File[]) => {
    if (!selectedCertificateId) {
      toast({ title: "Choose a case", description: "Select the loved one's case before uploading.", variant: "destructive" });
      return;
    }
    if (files.length > 10) {
      toast({ title: "Too many files", description: "You can upload up to 10 documents at a time.", variant: "destructive" });
      return;
    }
    const validTypes = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];
    const invalid = files.find((f) => !validTypes.includes(f.type));
    if (invalid) {
      toast({ title: "Invalid file type", description: `${invalid.name} is not a PDF or image file.`, variant: "destructive" });
      return;
    }
    const tooBig = files.find((f) => f.size > 10 * 1024 * 1024);
    if (tooBig) {
      toast({ title: "File too large", description: `${tooBig.name} exceeds the 10MB limit.`, variant: "destructive" });
      return;
    }
    setIsUploadingDoc(true);
    let uploaded = 0;
    const failed: string[] = [];
    for (const file of files) {
      try {
        const metaRes = await apiRequest("POST", "/api/uploads/request-url", {
          name: file.name,
          size: file.size,
          contentType: file.type,
          certificateId: selectedCertificateId,
        });
        const { uploadURL, objectPath } = await metaRes.json();
        const uploadRes = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type, "x-ms-blob-type": "BlockBlob" } });
        if (!uploadRes.ok) throw new Error("Upload failed");
        await apiRequest("POST", "/api/family-documents", {
          label: file.name.replace(/\.[^.]+$/, ""),
          documentType: docType,
          certificateId: selectedCertificateId,
          fileName: file.name,
          objectPath,
          contentType: file.type,
        });
        uploaded++;
      } catch {
        failed.push(file.name);
      }
    }
    queryClient.invalidateQueries({ queryKey: ["/api/family-documents"] });
    if (failed.length === 0) {
      toast({ title: uploaded === 1 ? "Document uploaded" : `${uploaded} documents uploaded`, description: "Your concierge team can now view them." });
    } else {
      toast({ title: `${uploaded} uploaded, ${failed.length} failed`, description: `Failed: ${failed.join(", ")}`, variant: "destructive" });
    }
    setIsUploadingDoc(false);
  };

  const deleteDocMutation = useMutation({
    mutationFn: async (docId: string) => {
      await apiRequest("DELETE", `/api/family-documents/${docId}`);
    },
    onSuccess: () => {
      setRemovingDocId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/family-documents"] });
      toast({ title: "Document removed", description: "It is no longer available to you or the Steps After Life team." });
    },
    onError: (error: any) => {
      toast({ title: "Could not remove the document", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  const toggle2FAMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/user/security/toggle-2fa", {});
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/user/security"] });
      toast({
        title: data.twoFactorEnabled ? "Sign-in codes are on" : "Sign-in codes are off",
        description: data.twoFactorEnabled
          ? "You'll receive a code by text message when signing in (email if the text can't be delivered)."
          : "You'll sign in with just your password.",
      });
    },
    onError: (error: any) => {
      toast({ title: "Could not change sign-in codes", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  const sendPhoneCodeMutation = useMutation({
    mutationFn: async (data: { phoneNumber: string }) => {
      const res = await apiRequest("POST", "/api/user/security/send-phone-code", data);
      return res.json();
    },
    onSuccess: () => {
      setPhoneStep("verify");
      setVerifyCode("");
      toast({ title: "Code sent", description: "We texted a verification code to your phone." });
    },
    onError: (error: any) => {
      toast({ title: "Could not send the code", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  const verifyPhoneCodeMutation = useMutation({
    mutationFn: async (data: { code: string }) => {
      const res = await apiRequest("POST", "/api/user/security/verify-phone-code", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/user/security"] });
      setPhoneStep("idle");
      setPhoneNumber("");
      setVerifyCode("");
      toast({ title: "Phone verified", description: "You can now turn on sign-in codes." });
    },
    onError: (error: any) => {
      toast({ title: "Verification failed", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  const security = securityQuery.data as any;
  const codesOn = !!security?.twoFactorEnabled || staffMfaRequired;

  return (
    <AppFormPage eyebrow="Your account" heading={<span data-testid="text-settings-title">Account <em>settings</em></span>} lede={user?.role === "user" ? "Your details, sign-in security and documents." : "Your details and sign-in security."}>
      <div className="sal-auth-panels">
        <section className="sal-auth-panel" aria-labelledby="settings-profile">
          <h2 id="settings-profile">Your details</h2>
          <dl className="sal-auth-facts">
            <div><dt>Name</dt><dd data-testid="text-user-name">{user?.firstName} {user?.lastName}</dd></div>
            <div><dt>Email</dt><dd data-testid="text-user-email">{user?.email}</dd></div>
          </dl>
        </section>

        <section className="sal-auth-panel" aria-labelledby="settings-phone">
          <h2 id="settings-phone">Phone</h2>
          {securityQuery.isLoading ? <Skeleton className="h-10 w-full" /> : <>
            {phoneStep === "idle" && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold" data-testid="text-phone-number">{security?.phoneNumber || "No phone number yet"}</span>
                  {security?.phoneNumber && (security?.phoneVerified
                    ? <Badge variant="secondary" data-testid="badge-phone-verified">Verified</Badge>
                    : <Badge variant="outline" data-testid="badge-phone-unverified">Not verified</Badge>)}
                </div>
                <Button variant="outline" onClick={() => setPhoneStep("enter")} data-testid="button-add-phone">{security?.phoneNumber ? "Change number" : "Add a number"}</Button>
              </div>
            )}
            {phoneStep === "enter" && (
              <form className="sal-auth-form" onSubmit={(e) => { e.preventDefault(); sendPhoneCodeMutation.mutate({ phoneNumber }); }}>
                <PhoneField value={phoneNumber} onChange={setPhoneNumber} />
                <p className="sal-auth-hint">We'll text a six-digit code to this number to confirm it's yours.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={sendPhoneCodeMutation.isPending || phoneNumber.replace(/\D/g, "").length !== 10} data-testid="button-send-phone-code">{sendPhoneCodeMutation.isPending ? "Sending…" : "Text me a code"}</Button>
                  <Button type="button" variant="ghost" onClick={() => { setPhoneStep("idle"); setPhoneNumber(""); }} data-testid="button-cancel-phone">Cancel</Button>
                </div>
              </form>
            )}
            {phoneStep === "verify" && (
              <form className="sal-auth-form" onSubmit={(e) => { e.preventDefault(); verifyPhoneCodeMutation.mutate({ code: verifyCode }); }}>
                <p>Enter the six-digit code we texted to <strong>{phoneNumber}</strong>.</p>
                <CodeInput value={verifyCode} onChange={setVerifyCode} testId="input-phone-verify-code" />
                <p className="sal-auth-hint">The code works for 10 minutes. If it doesn't arrive, wait until then before asking for another.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={verifyPhoneCodeMutation.isPending || verifyCode.length !== 6} data-testid="button-verify-phone-code">{verifyPhoneCodeMutation.isPending ? "Checking…" : "Confirm my phone"}</Button>
                  <Button type="button" variant="ghost" onClick={() => { setPhoneStep("enter"); setVerifyCode(""); }} data-testid="button-resend-phone-code">Back</Button>
                </div>
              </form>
            )}
          </>}
        </section>

        <section className="sal-auth-panel" aria-labelledby="settings-codes">
          <h2 id="settings-codes">Sign-in codes</h2>
          {securityQuery.isLoading ? <Skeleton className="h-10 w-full" /> : <>
            <div className="flex items-start justify-between gap-5">
              <p>
                {codesOn
                  ? security?.phoneVerified
                    ? `On. We text a code to your phone ending in ${security?.phoneNumber?.replace(/\D/g, "").slice(-4)} each time you sign in, with email as a backup.`
                    : "On. We email you a code each time you sign in. Verify your phone above to get texts instead."
                  : security?.phoneVerified
                    ? "Off. Turn this on to get a texted code each time you sign in. It helps keep other people out of your account."
                    : "Off. Verify your phone above to turn this on."}
              </p>
              <Switch checked={codesOn} onCheckedChange={() => toggle2FAMutation.mutate()} aria-labelledby="settings-codes" className="mt-0.5"
                disabled={toggle2FAMutation.isPending || staffMfaRequired || !security?.phoneVerified} data-testid="switch-toggle-2fa" />
            </div>
            {staffMfaRequired && <p className="sal-auth-hint">Staff accounts always need a code, so this can't be turned off.</p>}
          </>}
        </section>

        {user?.role === "user" && (
          <section className="sal-auth-panel" aria-labelledby="settings-access" data-testid="settings-family-access-link">
            <h2 id="settings-access">Cases you've been invited to</h2>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>See your identity check and sharing permissions for each one.</p>
              <Button asChild variant="outline"><Link href="/family-access" data-testid="link-settings-family-access">View my access</Link></Button>
            </div>
          </section>
        )}

        {user?.role === "user" && (
          <section className="sal-auth-panel" aria-labelledby="settings-documents">
            <h2 id="settings-documents">Your documents</h2>
            <p>Share things like wills, insurance policies or statements. Only you and our care team can see them.</p>
            <div className="sal-auth-row sal-auth-row-stack">
              <div className="sal-auth-field">
                <Label htmlFor="document-case">Which case?</Label>
                <Select value={selectedCertificateId} onValueChange={setSelectedCertificateId}>
                  <SelectTrigger id="document-case" data-testid="select-document-case"><SelectValue placeholder="Choose a case" /></SelectTrigger>
                  <SelectContent>{(certificatesQuery.data || []).map((certificate) => <SelectItem key={certificate.id} value={certificate.id}>{certificate.deceasedName}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="sal-auth-field">
                <Label htmlFor="document-type">What kind of document?</Label>
                <Select value={docType} onValueChange={setDocType}>
                  <SelectTrigger id="document-type" data-testid="select-doc-type"><SelectValue /></SelectTrigger>
                  <SelectContent>{FAMILY_DOCUMENT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={() => uploadInput.current?.click()} disabled={isUploadingDoc || !selectedCertificateId} data-testid="button-upload-my-doc">
                {isUploadingDoc ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}
                {isUploadingDoc ? "Uploading…" : "Choose files"}
              </Button>
              <p className="sal-auth-hint">
                {certificatesQuery.data?.length === 0 ? <>Add a <Link href="/upload" className="sal-auth-inline">death certificate</Link> first, so there's a case to attach them to.</>
                  : selectedCertificateId ? "Up to 10 PDFs or images, 10 MB each." : "Choose a case first."}
              </p>
              <input ref={uploadInput} type="file" className="hidden" multiple accept="image/jpeg,image/png,image/gif,image/webp,application/pdf" data-testid="input-upload-my-doc"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) handleDocUpload(files);
                  e.target.value = "";
                }} />
            </div>
            {myDocsQuery.isLoading ? (
              <Skeleton className="h-10 w-full" />
            ) : myDocsQuery.data && myDocsQuery.data.length > 0 ? (
              <div className="space-y-2">
                {myDocsQuery.data.map((doc: any) => (
                  <div key={doc.id} className="rounded-[3px] border bg-background p-3 text-sm" data-testid={`row-my-doc-${doc.id}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                                                <span className="truncate font-medium">{doc.label || doc.fileName}</span>
                        <Badge variant="secondary" className="shrink-0 text-sm" data-testid={`badge-doc-type-${doc.id}`}>
                          {FAMILY_DOCUMENT_TYPES.find((t) => t.value === doc.documentType)?.label || "Other"}
                        </Badge>
                        <span className="text-sm text-muted-foreground shrink-0 hidden sm:inline">{new Date(doc.uploadedAt).toLocaleDateString()}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button size="sm" variant="ghost" className="h-9 px-2" asChild data-testid={`button-view-my-doc-${doc.id}`}>
                          <a href={doc.objectPath} target="_blank" rel="noopener noreferrer" aria-label={`Open ${doc.label || doc.fileName}`}><ExternalLink className="h-4 w-4" /></a>
                        </Button>
                        <Button size="sm" variant="ghost" className="h-9 px-2 text-destructive" onClick={() => setRemovingDocId(doc.id)} aria-label={`Remove ${doc.label || doc.fileName}`} data-testid={`button-delete-my-doc-${doc.id}`}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    {removingDocId === doc.id && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3" role="alert">
                        <p className="mr-auto">Remove this document? You and our team will no longer be able to see it.</p>
                        <Button size="sm" variant="destructive" onClick={() => deleteDocMutation.mutate(doc.id)} disabled={deleteDocMutation.isPending} data-testid={`button-confirm-delete-my-doc-${doc.id}`}>Remove</Button>
                        <Button size="sm" variant="outline" onClick={() => setRemovingDocId(null)}>Keep it</Button>
                      </div>
                    )}
                    {doc.analysis?.status === "pending" && (
                       <div className="mt-2 text-sm text-muted-foreground flex items-center gap-1">
                         <Loader2 className="h-3 w-3 animate-spin" /> Looking for bills and recurring payments…
                       </div>
                     )}
                     {doc.analysis?.status === "failed" && (
                       <div className="mt-2 flex items-center justify-between gap-2 text-sm text-destructive">
                         <span>We couldn't scan this document.</span>
                         <Button size="sm" variant="outline" onClick={() => retryAnalysisMutation.mutate(doc.id)} disabled={retryAnalysisMutation.isPending}>Try again</Button>
                       </div>
                     )}
                     {doc.analysis?.status === "completed" && doc.analysis.suggestions?.length === 0 && (
                       <p className="mt-2 text-sm text-muted-foreground">
                         We found no recurring payments in this document.
                       </p>
                     )}
                     {!!doc.analysis?.suggestions?.filter((s: any) => s.status === "pending").length && (
                       <div className="mt-3 space-y-2 rounded-md bg-muted/40 p-3">
                          <div>
                            <p className="text-sm font-medium">Bills and recurring payments found</p>
                            <p className="text-sm text-muted-foreground">Review each suggestion below. Nothing is changed or cancelled automatically.</p>
                          </div>
                         {doc.analysis.suggestions.filter((s: any) => s.status === "pending").map((s: any) => (
                           <div key={s.id} className="space-y-3 rounded-[3px] border bg-background p-3">
                             <div className="flex items-start justify-between gap-2">
                               <div>
                                 <p className="font-medium">{s.merchantName}</p>
                                 <p className="text-sm text-muted-foreground">{s.description}{s.amountCents != null ? ` · $${(s.amountCents / 100).toFixed(2)}` : ""}{s.frequency ? ` · ${s.frequency}` : ""}</p>
                               </div>
                               <Badge variant="outline">{s.confidence || "low"} confidence</Badge>
                             </div>
                             <div className="rounded-md border border-primary/20 bg-primary/5 p-2">
                               <p className="text-sm font-medium">What to do next</p>
                               <p className="mt-1 text-sm text-muted-foreground">{s.recommendedAction || "Review this item with the concierge team before taking action."}</p>
                             </div>
                             <div className="flex flex-wrap items-center gap-2">
                               <Select value={s.category} onValueChange={(category) => updateSuggestionMutation.mutate({ id: s.id, category })}>
                                 <SelectTrigger className="h-8 w-[180px]"><SelectValue /></SelectTrigger>
                                 <SelectContent>
                                   <SelectItem value="financial">Financial</SelectItem>
                                   <SelectItem value="memberships">Memberships</SelectItem>
                                   <SelectItem value="subscriptions">Subscriptions</SelectItem>
                                   <SelectItem value="real_estate">Phone & utilities</SelectItem>
                                   <SelectItem value="protected_information">Protected information</SelectItem>
                                   <SelectItem value="miscellaneous">Miscellaneous</SelectItem>
                                 </SelectContent>
                               </Select>
                               <Button size="sm" onClick={() => confirmSuggestionMutation.mutate(s.id)} disabled={confirmSuggestionMutation.isPending}>Add for our team to review</Button>
                               <Button size="sm" variant="ghost" onClick={() => updateSuggestionMutation.mutate({ id: s.id, status: "dismissed" })}>Dismiss</Button>
                             </div>
                           </div>
                         ))}
                       </div>
                     )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="sal-auth-hint" data-testid="text-no-documents">Nothing here yet.</p>
            )}
          </section>
        )}
      </div>
    </AppFormPage>
  );
}
