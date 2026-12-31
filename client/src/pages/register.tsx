import { useState, useEffect, useRef } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ArrowRight, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest } from "@/lib/queryClient";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { SignupConsent } from "@/components/signup-consent";
import { AuthPage } from "@/components/auth-page";
import { CodeInput, EmailCodeEntry, PhoneField, SignupFields, SubmitButton, emptySignup, signupProblem } from "@/components/signup-form";

type RegistrationStep = "account" | "verify-email" | "phone" | "verify-phone" | "id-verification" | "complete";

export default function Register() {
  const { toast } = useToast();
  const [step, setStep] = useState<RegistrationStep>("account");
  const [userId, setUserId] = useState("");
  
  // Account form state
  const [values, setValues] = useState(emptySignup);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [communicationsConsent, setCommunicationsConsent] = useState(false);
  
  // Email verification state
  const [codeEntry, setCodeEntry] = useState(0);
  const [registrationToken, setRegistrationToken] = useState("");
  const [hasLinkedCertificate, setHasLinkedCertificate] = useState(false);

  // Phone verification state
  const [phoneNumber, setPhoneNumber] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  
  // ID verification state
  const [verificationSessionId, setVerificationSessionId] = useState("");
  const completionTracked = useRef(false);

  const completeSignup = (idVerification: "verified" | "skipped") => {
    setStep("complete");
    if (!completionTracked.current) {
      completionTracked.current = true;
      trackAnalyticsEvent("signup_completed", { id_verification: idVerification });
    }
  };

  // Confirming the email already signed them in, so go straight to the dashboard.
  useEffect(() => {
    if (step !== "complete") return;
    const timer = window.setTimeout(() => window.location.assign("/"), 2000);
    return () => window.clearTimeout(timer);
  }, [step]);

  // Create account mutation
  const createAccountMutation = useMutation({
    mutationFn: async (data: { email: string; password: string; firstName: string; lastName: string; consent: { termsAccepted: boolean; privacyAcknowledged: boolean; communicationsConsent: boolean } }) => {
      const response = await apiRequest("POST", "/api/auth/register", data);
      return response.json();
    },
    onSuccess: (data: any) => {
      trackAnalyticsEvent("signup_account_created", { linked_certificate: Boolean(data.linkedCertificate) });
      setUserId(data.userId);
      setRegistrationToken(data.registrationToken);
      if (data.linkedCertificate) setHasLinkedCertificate(true);
      setStep("verify-email");
      toast({
        title: "Check your email",
        description: "We sent a 6-digit verification code to your email address.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Registration failed",
        description: serverMessage(error, "Could not create account"),
        variant: "destructive",
      });
    },
  });

  // Email verification mutation
  const verifyEmailMutation = useMutation({
    mutationFn: async (data: { registrationToken: string; code: string }) => {
      const response = await apiRequest("POST", "/api/auth/verify-email", data);
      return response.json();
    },
    onSuccess: (data: any) => {
      if (data.hasLinkedCertificate) setHasLinkedCertificate(true);
      setStep("phone");
      toast({
        title: "Email verified!",
        description: data.hasLinkedCertificate
          ? "Your Certificate ID has been sent to your email. Now let's set up two-factor authentication."
          : "Now let's set up your phone for two-factor authentication.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Verification failed",
        description: serverMessage(error, "Invalid or expired code"),
        variant: "destructive",
      });
      setCodeEntry((entry) => entry + 1);
    },
  });

  // Resend email verification code
  const resendEmailCodeMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/auth/resend-verification", { registrationToken });
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "New code sent", description: "Check your email for the new verification code." });
      setCodeEntry((entry) => entry + 1);
    },
    onError: (error: any) => {
      toast({ title: "Failed to resend", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  // Send phone verification mutation
  const sendPhoneVerificationMutation = useMutation({
    mutationFn: async (data: { userId: string; phoneNumber: string }) => {
      const response = await apiRequest("POST", "/api/auth/send-phone-verification", data);
      return response.json();
    },
    onSuccess: () => {
      setStep("verify-phone");
      toast({
        title: "Code sent",
        description: "We texted a verification code to your phone.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Failed to send code",
        description: serverMessage(error, "Could not send verification code"),
        variant: "destructive",
      });
    },
  });

  // Verify phone mutation
  const verifyPhoneMutation = useMutation({
    mutationFn: async (data: { userId: string; code: string }) => {
      const response = await apiRequest("POST", "/api/auth/verify-phone", data);
      return response.json();
    },
    onSuccess: () => {
      setStep("id-verification");
      toast({
        title: "Phone verified",
        description: "Now let's verify your identity for added security.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Verification failed",
        description: serverMessage(error, "Invalid or expired code"),
        variant: "destructive",
      });
    },
  });

  // Create ID verification session mutation
  const createIdVerificationMutation = useMutation({
    mutationFn: async (data: { userId: string }) => {
      const response = await apiRequest("POST", "/api/auth/create-id-verification", data);
      return response.json();
    },
    onSuccess: (data: any) => {
      if (data.alreadyVerified) {
        completeSignup("verified");
        toast({
          title: "Already verified",
          description: "Your identity is already verified — no need to do it again.",
        });
        return;
      }
      setVerificationSessionId(data.sessionId);
      if (data.url) {
        window.open(data.url, "_blank");
      }
    },
    onError: (error: any) => {
      toast({
        title: "Verification setup failed",
        description: serverMessage(error, "Could not start ID verification"),
        variant: "destructive",
      });
    },
  });

  // Check ID verification status
  const { data: verificationStatus, refetch: refetchStatus } = useQuery({
    queryKey: ["/api/auth/id-verification-status", userId],
    enabled: step === "id-verification" && !!userId,
    refetchInterval: step === "id-verification" ? 3000 : false,
  });

  useEffect(() => {
    if (verificationStatus && (verificationStatus as any).status === "verified") {
      completeSignup("verified");
      toast({
        title: "Identity verified",
        description: "Your account is fully set up. Welcome to Steps After Life!",
      });
    }
  }, [verificationStatus, toast]);

  const handleAccountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = signupProblem(values, termsAccepted);
    if (problem) {
      toast({ ...problem, variant: "destructive" });
      return;
    }
    const { email, password, firstName, lastName } = values;
    createAccountMutation.mutate({
      email, password, firstName, lastName,
      consent: { termsAccepted, privacyAcknowledged: termsAccepted, communicationsConsent },
    });
  };

  const handlePhoneSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phoneNumber.replace(/\D/g, "");
    if (cleaned.length < 10) {
      toast({
        title: "Invalid phone number",
        description: "Please enter a valid phone number.",
        variant: "destructive",
      });
      return;
    }
    sendPhoneVerificationMutation.mutate({ userId, phoneNumber: `+1${cleaned}` });
  };

  const handlePhoneVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    verifyPhoneMutation.mutate({ userId, code: verificationCode });
  };

  const handleStartIdVerification = () => {
    createIdVerificationMutation.mutate({ userId });
  };

  const handleSkipIdVerification = () => {
    completeSignup("skipped");
  };

  const handleComplete = () => {
    window.location.href = "/";
  };

  const heading = {
    "account": { title: <>Create your <em>account</em></>, lede: "For families who need help with the accounts, notices and paperwork that follow a loss." },
    "verify-email": { title: <>Check your <em>email</em></>, lede: <>Enter the six-digit code we sent to <strong>{values.email}</strong>.</> },
    "phone": { title: <>Add your <em>phone</em></>, lede: "We'll text you a code. It makes signing in safer." },
    "verify-phone": { title: <>Check your <em>texts</em></>, lede: <>Enter the six-digit code we sent to <strong>{phoneNumber}</strong>.</> },
    "id-verification": { title: <>Confirm it's <em>you</em></>, lede: "Stripe Identity checks your ID, which helps protect your loved one's information." },
    "complete": { title: <>You're <em>all set</em></>, lede: `${hasLinkedCertificate ? "Your case is linked, and we've emailed your Certificate ID." : "Your account is ready."} Taking you to your dashboard…` },
  }[step];

  return (
    <AuthPage
      eyebrow="Family account"
      heading={heading.title}
      lede={heading.lede}
      steps={["Account", "Email", "Phone", "Identity"]}
      currentStep={{ "account": 0, "verify-email": 1, "phone": 2, "verify-phone": 2, "id-verification": 3, "complete": 4 }[step]}
      aside={{ title: "What happens next", items: [
        "Confirm your email and phone number",
        "Verify your identity, now or later",
        "Tell us about your loved one, and our care team can begin",
      ] }}
      links={step === "account" && <>
        <p>Already have an account? <Link href="/login" data-testid="link-login">Sign in</Link></p>
        <p>Planning ahead for yourself? <Link href="/heartplan-register">Create a HeartPlan instead</Link></p>
      </>}
    >
      {step === "account" && (
        <form onSubmit={handleAccountSubmit} className="sal-auth-form">
          <SignupFields values={values} onChange={setValues} />
          <SignupConsent idPrefix="family" termsAccepted={termsAccepted} onTermsChange={setTermsAccepted} communicationsConsent={communicationsConsent} onCommunicationsChange={setCommunicationsConsent} />
          <SubmitButton pending={createAccountMutation.isPending} pendingLabel="Creating your account…" data-testid="button-create-account">Create my account</SubmitButton>
        </form>
      )}

      {step === "verify-email" && (
        <div className="sal-auth-form">
          {hasLinkedCertificate && (
            <p className="sal-auth-note"><strong>We found your case.</strong> There's a pending invitation for this email. We'll send your Certificate ID once your email is confirmed.</p>
          )}
          <EmailCodeEntry key={codeEntry} pending={verifyEmailMutation.isPending} onComplete={(code) => verifyEmailMutation.mutate({ registrationToken, code })}
            onResend={() => resendEmailCodeMutation.mutate()} resending={resendEmailCodeMutation.isPending} testIdPrefix="input-email-code" resendTestId="button-resend-email-code" />
        </div>
      )}

      {step === "phone" && (
        <form onSubmit={handlePhoneSubmit} className="sal-auth-form">
          <PhoneField value={phoneNumber} onChange={setPhoneNumber} />
          <SubmitButton pending={sendPhoneVerificationMutation.isPending} pendingLabel="Sending your code…" data-testid="button-send-code">Text me a code</SubmitButton>
        </form>
      )}

      {step === "verify-phone" && (
        <form onSubmit={handlePhoneVerifySubmit} className="sal-auth-form">
          <CodeInput value={verificationCode} onChange={setVerificationCode} testId="input-otp" />
          <p className="sal-auth-hint">
            Didn't get it?{" "}
            <button type="button" className="sal-auth-inline" disabled={sendPhoneVerificationMutation.isPending}
              onClick={() => sendPhoneVerificationMutation.mutate({ userId, phoneNumber: `+1${phoneNumber.replace(/\D/g, "")}` })} data-testid="button-resend-code">
              Send a new code
            </button>
          </p>
          <SubmitButton pending={verifyPhoneMutation.isPending} pendingLabel="Checking your code…" disabled={verificationCode.length !== 6} data-testid="button-verify-phone">Confirm my phone</SubmitButton>
        </form>
      )}

      {step === "id-verification" && (
        <div className="sal-auth-form">
          {(verificationStatus as any)?.status === "pending" && (
            <p className="sal-auth-note flex items-center gap-2" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Your ID check is in progress. This page updates by itself.</p>
          )}
          {!verificationSessionId ? (
            <SubmitButton type="button" onClick={handleStartIdVerification} pending={createIdVerificationMutation.isPending} pendingLabel="Starting…" data-testid="button-start-id-verification">Verify my identity</SubmitButton>
          ) : (
            <Button onClick={() => refetchStatus()} variant="outline" size="lg" className="w-full" data-testid="button-check-status">Check my status</Button>
          )}
          <p className="sal-auth-hint">
            <button type="button" className="sal-auth-inline" onClick={handleSkipIdVerification} data-testid="button-skip-id-verification">Skip for now</button>. You can do this later.
          </p>
        </div>
      )}

      {step === "complete" && (
        <Button size="lg" className="sal-button" onClick={handleComplete} data-testid="button-go-to-dashboard">Go to my dashboard <ArrowRight aria-hidden="true" /></Button>
      )}
    </AuthPage>
  );
}
