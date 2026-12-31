import { useState, useCallback } from "react";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { formatDateInput, formatSsnInput } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Check, Copy, Loader2 } from "lucide-react";
import { AuthPage } from "@/components/auth-page";
import { FileDrop } from "@/components/file-drop";
import { SubmitButton } from "@/components/signup-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";

const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY"
];

const RELATIONSHIPS = ["Spouse", "Child", "Parent", "Sibling", "Grandchild", "Grandparent", "Legal Guardian", "Power of Attorney", "Executor of Estate", "Other"] as const;
const PLACE_TYPES = ["Hospital - Inpatient", "Hospital - Outpatient/ER", "Nursing Home / Long-Term Care", "Hospice Facility", "Decedent's Home", "Other Residence", "Assisted Living", "Other"] as const;

const certificateSchema = z.object({
  deceasedName: z.string().min(2, "Full legal name is required"),
  dateOfDeath: z.string().min(1, "Date of death is required"),
  dateOfBirth: z.string().min(1, "Date of birth is required"),
  ssn: z.string().optional(),
  issuingAuthority: z.string().min(2, "Issuing authority is required"),
  stateCode: z.string().min(2, "State is required"),
  countyCode: z.string().min(2, "County is required"),
  placeOfDeathType: z.string().optional(),
  placeOfDeathFacility: z.string().optional(),
  placeOfDeathAddress: z.string().optional(),
  placeOfDeathCity: z.string().optional(),
  placeOfDeathCounty: z.string().optional(),
  placeOfDeathState: z.string().optional(),
  placeOfDeathZip: z.string().optional(),
  causeOfDeath: z.string().optional(),
  submitterName: z.string().min(2, "Your name is required"),
  submitterOrganization: z.string().min(2, "Organization name is required"),
  submitterEmail: z.string().email("Valid email is required"),
  submitterPhone: z.string().optional(),
  submitterIsNextOfKin: z.boolean().default(true),
  nextOfKinName: z.string().optional(),
  nextOfKinRelationship: z.string().optional(),
  nextOfKinEmail: z.string().optional(),
  nextOfKinPhone: z.string().optional(),
  nextOfKinAddress: z.string().optional(),
  nextOfKinCity: z.string().optional(),
  nextOfKinState: z.string().optional(),
  nextOfKinZip: z.string().optional(),
}).refine((data) => {
  if (!data.submitterIsNextOfKin) {
    return !!data.nextOfKinName && data.nextOfKinName.length >= 2;
  }
  return true;
}, { message: "Next of kin name is required", path: ["nextOfKinName"] })
.refine((data) => {
  if (!data.submitterIsNextOfKin) {
    return !!data.nextOfKinEmail && data.nextOfKinEmail.includes("@");
  }
  return true;
}, { message: "Next of kin email is required", path: ["nextOfKinEmail"] })
.refine((data) => {
  if (!data.submitterIsNextOfKin) {
    return !!data.nextOfKinRelationship && data.nextOfKinRelationship.length >= 2;
  }
  return true;
}, { message: "Relationship to deceased is required", path: ["nextOfKinRelationship"] });

type CertificateFormData = z.infer<typeof certificateSchema>;

interface BlockchainResult {
  success: boolean;
  blockchainId: string;
  certificateNumber: string;
  blockchainHash: string;
  verificationStatus: string;
  aiVerificationStatus: string;
  message: string;
}

interface VerificationResult {
  success: boolean;
  verificationToken?: string;
  verification: {
    isAuthentic?: boolean;
    confidenceScore?: number;
    verificationStatus?: string;
    overallAssessment?: string;
    concerns?: string[];
    recommendations?: string[];
  };
  extractedData: Record<string, string | null>;
}

function VerifySection() {
  const { toast } = useToast();
  const [verifyId, setVerifyId] = useState("");
  const [verifyResult, setVerifyResult] = useState<any>(null);

  const verifyMutation = useMutation({
    mutationFn: async (blockchainId: string) => {
      const res = await fetch(`/api/blockchain/verify/${encodeURIComponent(blockchainId)}`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Verification failed");
      }
      return res.json();
    },
    onSuccess: (data) => setVerifyResult(data),
    onError: (error: Error) => {
      setVerifyResult(null);
      toast({ title: "No record found", description: error.message, variant: "destructive" });
    },
  });

  return (
    <section className="sal-auth-group mt-10 border-t pt-7" aria-labelledby="check-record">
      <h2 id="check-record">Check a record</h2>
      <form className="sal-auth-field" onSubmit={(e) => { e.preventDefault(); if (verifyId.trim()) verifyMutation.mutate(verifyId.trim()); }}>
        <Label htmlFor="verify-id">Record ID or certificate number</Label>
        <div className="flex gap-2">
          <Input id="verify-id" value={verifyId} onChange={(e) => setVerifyId(e.target.value)} data-testid="input-verify-blockchain-id" />
          <Button type="submit" variant="outline" className="h-12 px-6" disabled={verifyMutation.isPending || !verifyId.trim()} data-testid="button-verify">
            {verifyMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Checking" /> : "Check"}
          </Button>
        </div>
        <p className="sal-auth-hint">We'll confirm the record exists. Personal information is never shown.</p>
      </form>
      {verifyResult?.verified && (
        <div className="sal-auth-note" role="status">
          <p><strong>Record found.</strong> {verifyResult.status === "verified" ? "The certificate is verified." : "The certificate is waiting for review."}</p>
          <p>Issued by {verifyResult.issuingAuthority}, recorded {new Date(verifyResult.submittedAt).toLocaleDateString()}.</p>
        </div>
      )}
    </section>
  );
}

export default function BlockchainPortal() {
  const { toast } = useToast();
  const [lastResult, setLastResult] = useState<BlockchainResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const [uploadedFilePreview, setUploadedFilePreview] = useState<string | null>(null);
  const [documentObjectPath, setDocumentObjectPath] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [verificationResult, setVerificationResult] = useState<VerificationResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [step, setStep] = useState<"upload" | "review" | "form">("upload");

  const form = useForm<z.input<typeof certificateSchema>, unknown, CertificateFormData>({
    resolver: zodResolver(certificateSchema),
    defaultValues: {
      deceasedName: "",
      dateOfDeath: "",
      dateOfBirth: "",
      ssn: "",
      issuingAuthority: "",
      stateCode: "",
      countyCode: "",
      placeOfDeathType: "",
      placeOfDeathFacility: "",
      placeOfDeathAddress: "",
      placeOfDeathCity: "",
      placeOfDeathCounty: "",
      placeOfDeathState: "",
      placeOfDeathZip: "",
      causeOfDeath: "",
      submitterName: "",
      submitterOrganization: "",
      submitterEmail: "",
      submitterPhone: "",
      submitterIsNextOfKin: true,
      nextOfKinName: "",
      nextOfKinRelationship: "",
      nextOfKinEmail: "",
      nextOfKinPhone: "",
      nextOfKinAddress: "",
      nextOfKinCity: "",
      nextOfKinState: "",
      nextOfKinZip: "",
    },
  });

  const resizeImageForAI = useCallback((file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const MAX_DIM = 2048;
        let w = img.width;
        let h = img.height;
        if (w > MAX_DIM || h > MAX_DIM) {
          if (w > h) { h = Math.round(h * MAX_DIM / w); w = MAX_DIM; }
          else { w = Math.round(w * MAX_DIM / h); h = MAX_DIM; }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) { reject(new Error("Canvas not supported")); return; }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(img.src);
        resolve(dataUrl);
      };
      img.onerror = () => { URL.revokeObjectURL(img.src); reject(new Error("Failed to load image")); };
      img.src = URL.createObjectURL(file);
    });
  }, []);

  const handleFileSelect = useCallback(async (file: File) => {
    const supportedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
    if (!supportedTypes.includes(file.type)) {
      toast({ title: "Unsupported file type", description: "Please upload JPEG, PNG, GIF, WebP, or PDF", variant: "destructive" });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast({ title: "File too large", description: "Maximum file size is 20MB", variant: "destructive" });
      return;
    }
    setUploadProgress(0);
    setIsUploading(true);
    setVerificationResult(null);

    try {
      setUploadProgress(10);
      const uploadRes = await fetch("/api/blockchain/upload", { method: "POST", body: file, headers: { "Content-Type": file.type } });
      if (!uploadRes.ok) {
        const failure = await uploadRes.json().catch(() => null);
        throw new Error(failure?.error || "File upload failed — please try again");
      }
      const { objectPath } = await uploadRes.json();

      setDocumentObjectPath(objectPath);
      setUploadProgress(50);

      if (file.type.startsWith('image/')) {
        setUploadedFilePreview(URL.createObjectURL(file));
      } else {
        setUploadedFilePreview(null);
      }

      setIsVerifying(true);
      setUploadProgress(60);

      try {
        let dataUrlForAI: string;
        if (file.type.startsWith('image/')) {
          dataUrlForAI = await resizeImageForAI(file);
        } else {
          dataUrlForAI = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.onerror = () => reject(new Error("Failed to read file"));
            reader.readAsDataURL(file);
          });
        }

        setUploadProgress(70);

        const verifyRes = await fetch("/api/blockchain/verify-document", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageDataUrl: dataUrlForAI }),
        });

        if (!verifyRes.ok) {
          let errMsg = "Verification failed";
          try { const err = await verifyRes.json(); errMsg = err.error || errMsg; } catch {}
          throw new Error(errMsg);
        }

        const result: VerificationResult = await verifyRes.json();
        setVerificationResult(result);

        if (result.extractedData) {
          const ed = result.extractedData;
          if (ed.deceasedName) form.setValue("deceasedName", ed.deceasedName);
          if (ed.dateOfBirth) form.setValue("dateOfBirth", ed.dateOfBirth);
          if (ed.dateOfDeath) form.setValue("dateOfDeath", ed.dateOfDeath);
          if (ed.issuingAuthority) form.setValue("issuingAuthority", ed.issuingAuthority);
          if (ed.stateCode) form.setValue("stateCode", ed.stateCode);
          if (ed.countyCode) form.setValue("countyCode", ed.countyCode);
          if (ed.placeOfDeathType) form.setValue("placeOfDeathType", ed.placeOfDeathType);
          if (ed.placeOfDeathFacility) form.setValue("placeOfDeathFacility", ed.placeOfDeathFacility);
          if (ed.placeOfDeathCity) form.setValue("placeOfDeathCity", ed.placeOfDeathCity);
          if (ed.placeOfDeathCounty) form.setValue("placeOfDeathCounty", ed.placeOfDeathCounty);
          if (ed.placeOfDeathState) form.setValue("placeOfDeathState", ed.placeOfDeathState);
          if (ed.placeOfDeathZip) form.setValue("placeOfDeathZip", ed.placeOfDeathZip);
        }

        setUploadProgress(100);
        setStep("review");
      } catch (verifyError: any) {
        console.error("AI verification error:", verifyError);
        toast({
          title: "We couldn't check this automatically",
          description: "Your document is uploaded. You can fill in the details, and our team will check it.",
          variant: "default",
        });
        setStep("review");
        setVerificationResult({
          success: false,
          verification: {
            verificationStatus: "needs_review",
            confidenceScore: 0,
            overallAssessment: "The automatic check couldn't read this document. It's uploaded, and our care team will review it.",
          },
          extractedData: {},
        });
      } finally {
        setIsVerifying(false);
      }
    } catch (error: any) {
      console.error("Upload error:", error);
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
      setDocumentObjectPath(null);
      setUploadProgress(0);
    } finally {
      setIsUploading(false);
    }
  }, [form, toast, resizeImageForAI]);

  const createMutation = useMutation({
    mutationFn: async (data: CertificateFormData) => {
      const nokData = data.submitterIsNextOfKin
        ? {
            nextOfKinName: data.submitterName,
            nextOfKinRelationship: "Self / Filing Party",
            nextOfKinEmail: data.submitterEmail,
            nextOfKinPhone: data.submitterPhone || "",
            nextOfKinAddress: "",
            nextOfKinCity: "",
            nextOfKinState: "",
            nextOfKinZip: "",
          }
        : {
            nextOfKinName: data.nextOfKinName || "",
            nextOfKinRelationship: data.nextOfKinRelationship || "",
            nextOfKinEmail: data.nextOfKinEmail || "",
            nextOfKinPhone: data.nextOfKinPhone || "",
            nextOfKinAddress: data.nextOfKinAddress || "",
            nextOfKinCity: data.nextOfKinCity || "",
            nextOfKinState: data.nextOfKinState || "",
            nextOfKinZip: data.nextOfKinZip || "",
          };
      const payload = {
        ...data,
        ...nokData,
        documentUrl: documentObjectPath,
        verificationToken: verificationResult?.verificationToken,
      };
      const res = await fetch("/api/blockchain/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to create certificate");
      }
      return res.json();
    },
    onSuccess: (data: BlockchainResult) => {
      setLastResult(data);
      window.scrollTo(0, 0);
      setStep("upload");
      setUploadedFilePreview(null);
      setDocumentObjectPath(null);
        setVerificationResult(null);
      form.reset();
    },
    onError: (error: Error) => {
      toast({ title: "Could not create the record", description: error.message, variant: "destructive" });
    },
  });

  const copyToClipboard = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  const resetUpload = () => {
    setStep("upload");
    setUploadedFilePreview(null);
    setDocumentObjectPath(null);
    setVerificationResult(null);
    setUploadProgress(0);
    form.reset();
  };

  const verStatus = verificationResult?.verification?.verificationStatus;
  const verScore = verificationResult?.verification?.confidenceScore || 0;

  type FieldName = keyof z.input<typeof certificateSchema>;
  const text = (name: FieldName, label: string, testId: string, options: { hint?: string; type?: string; maxLength?: number; placeholder?: string; format?: (value: string) => string } = {}) => (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <Input {...field} value={String(field.value ?? "")} type={options.type} maxLength={options.maxLength} placeholder={options.placeholder} data-testid={testId}
            onChange={(e) => field.onChange(options.format ? options.format(e.target.value) : e.target.value)} />
        </FormControl>
        {options.hint && <FormDescription>{options.hint}</FormDescription>}
        <FormMessage />
      </FormItem>
    )} />
  );
  const choose = (name: FieldName, label: string, testId: string, options: readonly string[]) => (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <Select onValueChange={field.onChange} value={String(field.value ?? "")}>
          <FormControl><SelectTrigger data-testid={testId}><SelectValue placeholder="Select" /></SelectTrigger></FormControl>
          <SelectContent>{options.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
        </Select>
        <FormMessage />
      </FormItem>
    )} />
  );
  const date = { placeholder: "MM/DD/YYYY", maxLength: 10, format: formatDateInput };

  const aside = {
    title: "How we protect it",
    items: [
      "Scans are stored encrypted",
      "Every scan is checked, and a person reviews any we're unsure about",
      "A Record ID stands in for personal details",
      <>Questions? Call <a href="tel:8885572083">888-557-2083</a></>,
    ],
  };
  const steps = ["Document", "Check", "Details"];

  const copyRow = (label: string, value: string, key: string, valueTestId: string, buttonTestId: string) => (
    <div className="sal-auth-field">
      <p className="text-sm font-medium">{label}</p>
      <div className="sal-auth-code-value">
        <code data-testid={valueTestId}>{value}</code>
        <Button type="button" variant="outline" className="h-12 px-4" onClick={() => copyToClipboard(value, key)} aria-label={`Copy ${label}`} data-testid={buttonTestId}>
          {copied === key ? <><Check className="mr-1.5 h-4 w-4" aria-hidden="true" /> Copied</> : <><Copy className="mr-1.5 h-4 w-4" aria-hidden="true" /> Copy</>}
        </Button>
      </div>
    </div>
  );

  if (lastResult) return (
    <AuthPage eyebrow="Partner portal" steps={steps} currentStep={3} aside={aside}
      heading={<>Record <em>created</em></>}
      lede="Share the Record ID with the Steps After Life care team. Keep a copy for your files.">
      <div className="sal-auth-form">
        {copyRow("Record ID", lastResult.blockchainId, "recordId", "text-blockchain-id", "button-copy-blockchain-id")}
        {copyRow("Certificate number", lastResult.certificateNumber, "certNumber", "text-cert-number", "button-copy-cert-number")}
        <p className="sal-auth-note"><strong>{lastResult.aiVerificationStatus === "verified" ? "Verified." : "Waiting for review."}</strong> {lastResult.message}</p>
        <Button type="button" size="lg" className="sal-button" onClick={() => setLastResult(null)} data-testid="button-create-another">Create another record</Button>
      </div>
    </AuthPage>
  );

  if (step === "review" && verificationResult) {
    const concerns = verificationResult.verification?.concerns || [];
    return (
      <AuthPage eyebrow="Partner portal" steps={steps} currentStep={1} aside={aside}
        heading={verStatus === "verified" ? <>The scan <em>looks good</em></> : verStatus === "rejected" ? <>We can't <em>accept this scan</em></> : <>This one needs <em>a person</em></>}
        lede={verStatus === "verified"
          ? "Next, confirm the details we read from it."
          : verStatus === "rejected"
            ? "It didn't pass our check. Please upload a clearer scan or a different document."
            : "We couldn't fully check it automatically. You can carry on, and our care team will review it."}
        links={verStatus !== "rejected" && <p><button type="button" className="sal-auth-inline" onClick={resetUpload} data-testid="button-reset-upload">Upload a different document</button></p>}>
        <div className="sal-auth-form">
          <div className="sal-auth-note flex gap-4">
            {uploadedFilePreview && <img src={uploadedFilePreview} alt="Your scan" className="h-24 w-20 shrink-0 rounded-[3px] border object-cover" />}
            <div className="min-w-0 flex-1 space-y-2">
              {verScore > 0 && <><p className="font-semibold">Confidence: {verScore}%</p><Progress value={verScore} className="h-2" aria-label="Confidence" /></>}
              <p>{verificationResult.verification?.overallAssessment}</p>
              {concerns.length > 0 && <><p className="font-semibold">What we noticed</p><ul className="list-disc pl-5">{concerns.map((concern, i) => <li key={i}>{concern}</li>)}</ul></>}
            </div>
          </div>
          {verStatus === "rejected"
            ? <Button type="button" size="lg" className="sal-button" onClick={resetUpload} data-testid="button-reset-upload">Upload another document</Button>
            : <Button type="button" size="lg" className="sal-button" onClick={() => { setStep("form"); window.scrollTo(0, 0); }} data-testid="button-proceed-to-form">Continue to the details</Button>}
        </div>
      </AuthPage>
    );
  }

  if (step === "form") return (
    <AuthPage eyebrow="Partner portal" steps={steps} currentStep={2} aside={aside}
      heading={<>Complete the <em>details</em></>}
      lede={verStatus === "verified"
        ? "We filled in what we could read. Please check it against the certificate."
        : documentObjectPath
          ? "Fill in what you can. Our care team will review the document."
          : "Fill in what you can. Our care team will collect the certificate later."}
      links={<p><button type="button" className="sal-auth-inline" onClick={resetUpload} data-testid="button-start-over">{documentObjectPath ? "Start over with a different document" : "Upload a document instead"}</button></p>}>
      <Form {...form}>
        <form onSubmit={form.handleSubmit((data) => createMutation.mutate(data))} className="sal-auth-form" noValidate>
          <section className="sal-auth-group" aria-labelledby="portal-you">
            <h2 id="portal-you">About you</h2>
            {text("submitterName", "Your full name", "input-submitter-name")}
            {text("submitterOrganization", "Your organization", "input-submitter-org")}
            <div className="sal-auth-row sal-auth-row-stack">
              {text("submitterEmail", "Email", "input-submitter-email", { type: "email" })}
              {text("submitterPhone", "Phone (optional)", "input-submitter-phone", { type: "tel" })}
            </div>
          </section>

          <section className="sal-auth-group" aria-labelledby="portal-kin">
            <h2 id="portal-kin">Next of kin</h2>
            <FormField control={form.control} name="submitterIsNextOfKin" render={({ field }) => (
              <FormItem className="sal-auth-note flex items-center justify-between gap-4 space-y-0">
                <div>
                  <FormLabel>I am the next of kin</FormLabel>
                  <FormDescription>{field.value ? "We'll use your details above. Turn this off to enter someone else." : "Enter their details below."}</FormDescription>
                </div>
                <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} data-testid="switch-is-next-of-kin" /></FormControl>
              </FormItem>
            )} />
            {!form.watch("submitterIsNextOfKin") && <>
              {text("nextOfKinName", "Their full name", "input-nok-name")}
              {choose("nextOfKinRelationship", "Relationship to the person who died", "select-nok-relationship", RELATIONSHIPS)}
              <div className="sal-auth-row sal-auth-row-stack">
                {text("nextOfKinEmail", "Email", "input-nok-email", { type: "email", hint: "We'll send them an invitation." })}
                {text("nextOfKinPhone", "Phone (optional)", "input-nok-phone", { type: "tel" })}
              </div>
              {text("nextOfKinAddress", "Street address (optional)", "input-nok-address")}
              <div className="sal-auth-row">
                {text("nextOfKinCity", "City", "input-nok-city")}
                {text("nextOfKinState", "State", "input-nok-state")}
              </div>
              {text("nextOfKinZip", "ZIP code", "input-nok-zip")}
            </>}
          </section>

          <section className="sal-auth-group" aria-labelledby="portal-deceased">
            <h2 id="portal-deceased">The person who died</h2>
            {text("deceasedName", "Full legal name", "input-deceased-name")}
            <div className="sal-auth-row">
              {text("dateOfBirth", "Date of birth", "input-dob", date)}
              {text("dateOfDeath", "Date of death", "input-dod", date)}
            </div>
            {text("ssn", "Social Security number (optional)", "input-ssn", { placeholder: "111-11-1111", maxLength: 11, format: formatSsnInput, hint: "Stored encrypted." })}
            {text("causeOfDeath", "Cause of death (optional)", "input-cause-of-death")}
          </section>

          <section className="sal-auth-group" aria-labelledby="portal-certificate">
            <h2 id="portal-certificate">The certificate</h2>
            <div className="sal-auth-row">
              {choose("stateCode", "State", "select-state", US_STATES)}
              {text("countyCode", "County", "input-county")}
            </div>
            {text("issuingAuthority", "Issuing authority", "input-issuing-authority", { hint: "For example, the county registrar or clerk named on the certificate." })}
          </section>

          <section className="sal-auth-group" aria-labelledby="portal-place">
            <h2 id="portal-place">Place of death (optional)</h2>
            {choose("placeOfDeathType", "Type of place", "select-pod-type", PLACE_TYPES)}
            {text("placeOfDeathFacility", "Facility name", "input-pod-facility")}
            {text("placeOfDeathAddress", "Street address", "input-pod-address")}
            <div className="sal-auth-row">
              {text("placeOfDeathCity", "City", "input-pod-city")}
              {text("placeOfDeathCounty", "County", "input-pod-county")}
            </div>
            <div className="sal-auth-row">
              {choose("placeOfDeathState", "State", "select-pod-state", US_STATES)}
              {text("placeOfDeathZip", "ZIP code", "input-pod-zip", { maxLength: 10 })}
            </div>
          </section>

          <SubmitButton pending={createMutation.isPending} pendingLabel="Creating the record…" data-testid="button-create-blockchain">Create record</SubmitButton>
        </form>
      </Form>
    </AuthPage>
  );

  return (
    <AuthPage eyebrow="Partner portal" steps={steps} currentStep={0} aside={aside}
      heading={<>Add a death <em>certificate</em></>}
      lede="For funeral homes and other partners. Upload a scan, check the details, and we'll give you a Record ID to share with our care team.">
      <div className="sal-auth-form">
        <FileDrop id="partner-certificate" title="Drop the scan here, or choose a file" hint="PDF, JPEG, PNG, GIF or WebP, up to 20 MB"
          accept="image/jpeg,image/png,image/gif,image/webp,application/pdf" onFile={handleFileSelect} testId="dropzone-certificate" inputTestId="input-partner-certificate"
          busy={isVerifying ? { title: "Checking your document…", progress: uploadProgress } : isUploading ? { title: "Uploading your document…", progress: uploadProgress } : null} />
        <p className="sal-auth-hint">
          Don't have it yet? <button type="button" className="sal-auth-inline" disabled={isUploading || isVerifying} onClick={() => { setStep("form"); window.scrollTo(0, 0); }} data-testid="button-skip-upload">Continue without a document</button>. Our care team can collect it later.
        </p>
      </div>
      <VerifySection />
    </AuthPage>
  );
}
