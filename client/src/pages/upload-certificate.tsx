import { useState } from "react";
import { useForm } from "react-hook-form";
import { formatDateInput, formatOcrDate, formatSsnInput } from "@/lib/utils";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowRight } from "lucide-react";
import { AppFormPage } from "@/components/auth-page";
import { FileDrop } from "@/components/file-drop";
import { SubmitButton } from "@/components/signup-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { serverMessage } from "@/lib/auth-utils";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { insertCertificateSchema, type InsertCertificate } from "@shared/schema";
import { z } from "zod";
import { trackAnalyticsEvent } from "@/lib/analytics";

const certificateFormSchema = insertCertificateSchema.extend({
  deceasedName: insertCertificateSchema.shape.deceasedName.min(2, "Name must be at least 2 characters"),
  certificateNumber: insertCertificateSchema.shape.certificateNumber.min(5, "Certificate number must be at least 5 characters"),
  issuingAuthority: insertCertificateSchema.shape.issuingAuthority.min(2, "Issuing authority is required"),
  submitterRelationship: z.string().min(1, "Please select your relationship to your loved one"),
  estateStatus: z.string().min(1, "Please answer the estate question"),
}).superRefine((data, ctx) => {
  if (data.estateStatus === "yes" && !data.isAuthorizedExecutor) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["isAuthorizedExecutor"],
      message: "Please tell us if you are the authorized executor",
    });
  }
});

const RELATIONSHIP_OPTIONS = [
  "Spouse",
  "Child",
  "Parent",
  "Sibling",
  "Grandchild",
  "Other Family Member",
  "Friend",
  "Legal Representative",
  "Other",
];

type CertificateFormValues = InsertCertificate;

const ISSUING_AUTHORITIES = [
  "California Dept of Public Health",
  "New York State DOH",
  "Texas DSHS",
  "Florida DOH",
  "County Registrar",
  "City Health Department",
];

const FILE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];
const MAX_FILE_SIZE = 20 * 1024 * 1024;

interface VerificationData {
  isAuthentic: boolean;
  confidenceScore: number;
  verificationStatus: "verified" | "needs_review" | "rejected";
  findings?: {
    officialSeal?: { present: boolean; description: string; confidence: number };
    signatures?: { present: boolean; count: number; types: string[]; confidence: number };
    documentFormat?: { valid: boolean; description: string; confidence: number };
    typography?: { consistent: boolean; issues: string[]; confidence: number };
    securityFeatures?: { present: boolean; features: string[]; confidence: number };
    certificateNumber?: { present: boolean; format: string; confidence: number };
    issuingAuthority?: { present: boolean; name: string; legitimate: boolean; confidence: number };
    dateStamps?: { present: boolean; consistent: boolean; confidence: number };
  };
  overallAssessment: string;
  concerns?: string[];
  recommendations?: string[];
}

export default function UploadCertificate() {
  const [, navigate] = useLocation();
  const [currentStep, setCurrentStep] = useState(0);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [documentObjectPath, setDocumentObjectPath] = useState<string | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [verification, setVerification] = useState<VerificationData | null>(null);
  const [isEditingVerify, setIsEditingVerify] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const form = useForm<z.input<typeof certificateFormSchema>, unknown, z.output<typeof certificateFormSchema>>({
    resolver: zodResolver(certificateFormSchema),
    defaultValues: {
      deceasedName: "",
      deceasedSsn: "",
      dateOfDeath: "",
      dateOfBirth: "",
      certificateNumber: "",
      issuingAuthority: "",
      status: "pending",
      submitterRelationship: "",
      estateStatus: "",
      isAuthorizedExecutor: "",
    },
  });

  const createCertificate = useMutation({
    mutationFn: async (data: CertificateFormValues) => {
      const response = await apiRequest("POST", "/api/certificates", data);
      return response.json();
    },
    onSuccess: async (data) => {
      trackAnalyticsEvent("certificate_or_case_created", {
        workflow: "certificate_upload",
        input_method: "upload",
        ocr_used: true,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/certificates"] });
      queryClient.invalidateQueries({ queryKey: ["/api/accounts"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/status"] });
      toast({
          title: "Death certificate added",
          description: "Your document is protected and saved with this case.",
      });
      navigate("/onboarding");
    },
    onError: (error: Error) => {
      toast({
        title: "Could not add the certificate",
        description: serverMessage(error, "Please check the details and try again."),
        variant: "destructive",
      });
    },
  });

  const processFile = async (file: File) => {
    if (!FILE_TYPES.includes(file.type)) {
      toast({ title: "That file type won't work", description: "Choose a PDF, JPEG, PNG, GIF or WebP file.", variant: "destructive" });
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      toast({ title: "That file is too large", description: "The file must be 20 MB or smaller.", variant: "destructive" });
      return;
    }
    // Start clean, so details from an earlier file can't be saved with this one.
    form.reset();
    setVerification(null);
    setReadFailed(false);
    setUploadedFile(file);
    setIsExtracting(true);
    setDocumentObjectPath(null);

    // Store the actual document in object storage so it stays on file with the case
    try {
      const urlRes = await fetch("/api/uploads/request-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
      });
      if (urlRes.ok) {
        const { uploadURL, objectPath } = await urlRes.json();
        const putRes = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type, "x-ms-blob-type": "BlockBlob" } });
        if (putRes.ok) {
          setDocumentObjectPath(objectPath);
        }
      }
      if (!urlRes.ok) {
        console.error("Document storage setup failed");
      }
    } catch (storeError) {
      console.error("Document storage error:", storeError);
    }

    try {
      const reader = new FileReader();
      reader.onload = async (e) => {
        const dataUrl = e.target?.result as string;
        
        if (!dataUrl) {
          toast({
            title: "Error",
            description: "Failed to read file. Please try again.",
            variant: "destructive",
          });
          setIsExtracting(false);
          return;
        }

        try {
          const response = await apiRequest("POST", "/api/ocr/certificate", {
            imageDataUrl: dataUrl
          });
          const result = await response.json();

          // Store verification data
          if (result.verification) {
            setVerification(result.verification);
          }

          // Handle rejected documents
          if (result.verification?.verificationStatus === "rejected") {
            setIsExtracting(false);
            return;
          }

          if (result.success && result.extractedData) {
            const data = result.extractedData;
            
            if (data.deceasedName) form.setValue("deceasedName", data.deceasedName);
            if (data.deceasedSsn) form.setValue("deceasedSsn", data.deceasedSsn);
            if (data.dateOfBirth) form.setValue("dateOfBirth", formatOcrDate(data.dateOfBirth));
            if (data.dateOfDeath) form.setValue("dateOfDeath", formatOcrDate(data.dateOfDeath));
            if (data.certificateNumber) form.setValue("certificateNumber", data.certificateNumber);
            if (data.issuingAuthority) form.setValue("issuingAuthority", data.issuingAuthority);
            const missingRequiredDetails = !data.deceasedName || !data.certificateNumber || !data.issuingAuthority;
            setIsEditingVerify(missingRequiredDetails);

            setCurrentStep(1);
          } else {
            setReadFailed(true);
          }
        } catch (error: any) {
          console.error("OCR error:", error);
          if (/^401/.test(error?.message || "")) {
            toast({ title: "You've been signed out", description: "Please sign in again to continue.", variant: "destructive" });
          } else {
            setReadFailed(true);
          }
        }
        
        setIsExtracting(false);
      };

      reader.onerror = () => {
        toast({
          title: "Error",
          description: "Failed to read the file. Please try again.",
          variant: "destructive",
        });
        setIsExtracting(false);
      };

      reader.readAsDataURL(file);
    } catch (error) {
      console.error("File processing error:", error);
      setIsExtracting(false);
    }
  };

  const removeFile = () => {
    setUploadedFile(null);
    setDocumentObjectPath(null);
    setVerification(null);
    setReadFailed(false);
    form.reset();
    setCurrentStep(0);
  };

  const onSubmit = (data: CertificateFormValues) => {
    if (currentStep < 2) {
      setIsEditingVerify(false);
      setCurrentStep(currentStep + 1);
      toTop();
    } else {
      createCertificate.mutate({
        ...data,
        documentUrl: documentObjectPath,
        isAuthorizedExecutor: data.estateStatus === "yes" ? data.isAuthorizedExecutor : null,
      });
    }
  };

  // The page scrolls inside the dashboard, not the window.
  const toTop = () => document.querySelector(".sal-auth-app")?.scrollIntoView();
  const formValues = form.watch();

  type FieldName = "deceasedName" | "deceasedSsn" | "dateOfBirth" | "dateOfDeath" | "certificateNumber" | "issuingAuthority";
  const text = (name: FieldName, label: string, testId: string, options: { hint?: string; placeholder?: string; maxLength?: number; list?: string; format?: (value: string) => string } = {}) => (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <FormControl>
          <Input {...field} value={field.value ?? ""} placeholder={options.placeholder} maxLength={options.maxLength} list={options.list} data-testid={testId}
            onChange={(e) => field.onChange(options.format ? options.format(e.target.value) : e.target.value)} />
        </FormControl>
        {options.hint && <FormDescription>{options.hint}</FormDescription>}
        <FormMessage />
      </FormItem>
    )} />
  );
  const choose = (name: "submitterRelationship" | "estateStatus" | "isAuthorizedExecutor", label: string, testId: string, options: readonly (readonly [string, string])[]) => (
    <FormField control={form.control} name={name} render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <Select onValueChange={field.onChange} value={field.value || ""}>
          <FormControl><SelectTrigger data-testid={testId}><SelectValue placeholder="Select an answer" /></SelectTrigger></FormControl>
          <SelectContent>{options.map(([value, optionLabel]) => <SelectItem key={value} value={value}>{optionLabel}</SelectItem>)}</SelectContent>
        </Select>
        <FormMessage />
      </FormItem>
    )} />
  );
  const date = { placeholder: "MM/DD/YYYY", maxLength: 10, format: formatDateInput };

  const rejected = verification?.verificationStatus === "rejected";
  const enterManually = () => {
    setIsEditingVerify(true);
    setCurrentStep(1);
    toTop();
  };
  const facts = [
    ["Full name", formValues.deceasedName],
    ["Social Security number", formValues.deceasedSsn ? `***-**-${formValues.deceasedSsn.replace(/[^\d]/g, "").slice(-4)}` : ""],
    ["Date of birth", formValues.dateOfBirth],
    ["Date of death", formValues.dateOfDeath],
    ["Certificate number", formValues.certificateNumber],
    ["Issued by", formValues.issuingAuthority],
  ] as const;

  const heading = [
    { title: <>Start with the death <em>certificate</em></>, lede: "Upload a photo or scan. We'll read it and fill in the official details, so you don't have to type them." },
    uploadedFile && !readFailed && !rejected
      ? { title: <>Check the <em>details</em></>, lede: "Here's what we read. Please make sure it matches the certificate exactly." }
      : { title: <>Enter the <em>details</em></>, lede: "Copy these from the death certificate exactly as they appear." },
    { title: <>Ready to <em>save</em></>, lede: "We'll add this to your case. Next, we'll confirm your ID and ask for your permission to act for you." },
  ][currentStep];

  return (
    <AppFormPage eyebrow="Your family's case" heading={heading.title} lede={heading.lede} steps={["Certificate", "Details", "Save"]} currentStep={currentStep}>
      <Form {...form}>
        {/* If something needs fixing, open the fields so the message can be seen. */}
        <form onSubmit={form.handleSubmit(onSubmit, (errors) => {
          setCurrentStep(1);
          if (errors.deceasedName || errors.certificateNumber || errors.issuingAuthority) setIsEditingVerify(true);
        })} className="sal-auth-form" noValidate>
          {currentStep === 0 && <>
            <FileDrop id="certificate-file" title="Drop the certificate here, or choose a file" hint="PDF, JPEG, PNG, GIF or WebP, up to 20 MB" accept={FILE_TYPES.join(",")}
              onFile={processFile} fileName={uploadedFile?.name} testId="dropzone-certificate" inputTestId="input-file-certificate"
              busy={isExtracting ? { title: "Reading your document…" } : null} />

            {!isExtracting && rejected && (
              <div className="sal-auth-note" role="alert" data-testid="card-verification-report">
                <p><strong>We couldn't accept this document.</strong> {verification?.overallAssessment}</p>
                {!!verification?.concerns?.length && <ul className="mt-2 list-disc pl-5">{verification.concerns.map((concern) => <li key={concern}>{concern}</li>)}</ul>}
                <p className="mt-2">Try a clearer photo, or call us at <a className="font-semibold underline underline-offset-4" href="tel:8885572083">888-557-2083</a>.</p>
              </div>
            )}
            {!isExtracting && readFailed && (
              <div className="sal-auth-note" role="alert">
                <p><strong>We couldn't read this one.</strong> {documentObjectPath ? "Your file is uploaded. Try a clearer photo, or type the details yourself." : "Try a clearer photo, or type the details yourself."}</p>
                <Button type="button" variant="outline" className="mt-3" onClick={enterManually} data-testid="button-enter-after-failure">Type the details</Button>
              </div>
            )}

            {!isExtracting && <p className="sal-auth-hint">
              Taking a photo? Get all four corners and the certificate number in the picture.{" "}
              <button type="button" className="sal-auth-inline" onClick={enterManually} data-testid="button-enter-certificate-manually">I can't upload it, so I'll type the details</button>
            </p>}
          </>}

          {currentStep === 1 && <>
            {uploadedFile && verification?.verificationStatus === "needs_review" && (
              <p className="sal-auth-note"><strong>Our team will take a second look at this document.</strong> You can carry on, but please check each detail carefully.</p>
            )}
            {uploadedFile && !documentObjectPath && (
              <p className="sal-auth-note" role="alert"><strong>We couldn't save a copy of your file.</strong> Go back and upload it again, or carry on without it and call us at <a className="font-semibold underline underline-offset-4" href="tel:8885572083">888-557-2083</a>.</p>
            )}

            <section className="sal-auth-panel" aria-labelledby="certificate-details">
              <div className="flex items-center justify-between gap-3">
                <h2 id="certificate-details">From the certificate</h2>
                <Button type="button" variant="outline" size="sm" onClick={() => setIsEditingVerify(!isEditingVerify)} data-testid="button-edit-verify">{isEditingVerify ? "Done" : "Edit"}</Button>
              </div>
              {isEditingVerify ? (
                <div className="sal-auth-group">
                  {text("deceasedName", "Your loved one's full legal name", "input-edit-deceased-name")}
                  {text("deceasedSsn", "Social Security number", "input-edit-deceased-ssn", { placeholder: "111-11-1111", maxLength: 11, format: formatSsnInput, hint: "We use it for credit protection and government notices." })}
                  <div className="sal-auth-row">
                    {text("dateOfBirth", "Date of birth", "input-edit-date-of-birth", date)}
                    {text("dateOfDeath", "Date of death", "input-edit-date-of-death", date)}
                  </div>
                  {text("certificateNumber", "Certificate number", "input-edit-certificate-number")}
                  {text("issuingAuthority", "Issued by", "input-edit-issuing-authority", { list: "issuing-authorities", hint: "The state, county or city office named on the certificate." })}
                  <datalist id="issuing-authorities">{ISSUING_AUTHORITIES.map((authority) => <option key={authority} value={authority} />)}</datalist>
                </div>
              ) : (
                <dl className="sal-auth-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "Not found"}</dd></div>)}</dl>
              )}
            </section>

            <section className="sal-auth-panel" aria-labelledby="family-questions" data-testid="section-required-family-questions">
              <h2 id="family-questions">A few things only you can tell us</h2>
              {choose("submitterRelationship", "Your relationship to your loved one", "select-required-relationship", RELATIONSHIP_OPTIONS.map((option) => [option, option] as const))}
              {choose("estateStatus", "Did they have a will, trust or estate plan?", "select-required-estate-status", [["yes", "Yes"], ["no", "No, not that I know of"], ["unsure", "I'm not sure"]])}
              {formValues.estateStatus === "yes" && choose("isAuthorizedExecutor", "Are you the executor, the person named to carry it out?", "select-required-authorized-executor", [["yes", "Yes"], ["no", "No, someone else is"], ["unsure", "I'm not sure"]])}
            </section>
          </>}

          {currentStep === 2 && (
            <section className="sal-auth-panel" aria-label="What we'll save">
              <dl className="sal-auth-facts">
                <div><dt>Your loved one</dt><dd>{formValues.deceasedName}</dd></div>
                <div><dt>Certificate number</dt><dd>{formValues.certificateNumber}</dd></div>
                <div><dt>Document</dt><dd>{documentObjectPath ? uploadedFile?.name : "None uploaded"}</dd></div>
              </dl>
              <p className="sal-auth-hint">Saving doesn't contact any companies or close any accounts.</p>
            </section>
          )}

          {currentStep > 0 && <>
            {currentStep === 2
              ? <SubmitButton pending={createCertificate.isPending} pendingLabel="Saving…" data-testid="button-next">Save to my case</SubmitButton>
              : <Button type="submit" size="lg" className="sal-button" data-testid="button-next">Continue <ArrowRight aria-hidden="true" /></Button>}
            <p className="sal-auth-hint">
              <button type="button" className="sal-auth-inline" disabled={createCertificate.isPending} data-testid="button-back"
                onClick={() => { setIsEditingVerify(false); setCurrentStep(currentStep - 1); toTop(); }}>Back</button>
              {currentStep === 1 && uploadedFile && <>{" · "}<button type="button" className="sal-auth-inline" onClick={removeFile} data-testid="button-remove-file">Remove this file and start over</button></>}
            </p>
          </>}
        </form>
      </Form>
    </AppFormPage>
  );
}
