import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Loader2 } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest } from "@/lib/queryClient";
import { AuthPage } from "@/components/auth-page";
import { SignupConsent } from "@/components/signup-consent";
import { CodeInput, SignupFields, SubmitButton, emptySignup, signupProblem } from "@/components/signup-form";

type Consent = { termsAccepted: boolean; privacyAcknowledged: boolean; communicationsConsent: boolean };
type VerifyResult = { success: boolean; requiresSignIn: boolean; nextPath: "/family-access" | "/" | "/login"; sharedMember: boolean };

export default function FamilyRegister() {
  const { toast } = useToast();
  const [values, setValues] = useState(emptySignup);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [communicationsConsent, setCommunicationsConsent] = useState(false);
  const [verificationStep, setVerificationStep] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [verified, setVerified] = useState(false);
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const [verificationResult, setVerificationResult] = useState<VerifyResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [resendSeconds, setResendSeconds] = useState(0);

  const token = new URLSearchParams(window.location.search).get("token") || "";
  const inviteQuery = useQuery({
    queryKey: ["/api/family-invite", token],
    queryFn: async () => {
      if (!token) throw new Error("No invitation token");
      const response = await fetch(`/api/family-invite/${token}`, { credentials: "include" });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Invalid invitation");
      }
      return response.json() as Promise<{
        deceasedName: string; email: string; recipientName?: string;
        registrationReference?: string; existingAccount: boolean;
        sharedAccess: boolean; sharingAuthorized: boolean;
      }>;
    },
    enabled: !!token,
    retry: false,
  });
  const invite = inviteQuery.data;
  const existingAccount = invite?.existingAccount === true;

  useEffect(() => {
    if (!invite?.recipientName || invite.existingAccount) return;
    const parts = invite.recipientName.trim().split(/\s+/);
    setValues(current => ({ ...current, firstName: current.firstName || parts[0] || "", lastName: current.lastName || parts.slice(1).join(" ") }));
  }, [invite?.recipientName, invite?.existingAccount]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const consent: Consent = { termsAccepted, privacyAcknowledged: termsAccepted, communicationsConsent };
  const registerMutation = useMutation({
    mutationFn: async () => {
      const body = existingAccount
        ? { existingAccount: true, consent }
        : { firstName: values.firstName.trim(), lastName: values.lastName.trim(), password: values.password, consent };
      const response = await apiRequest("POST", `/api/family-invite/${token}/register`, body);
      return response.json();
    },
    onSuccess: (data: any) => {
      setErrorMessage("");
      if (data.requiresSignIn) {
        setVerificationResult({ success: true, requiresSignIn: true, nextPath: "/login", sharedMember: !!invite?.sharedAccess });
        setVerified(true);
        return;
      }
      if (data.requiresVerification || existingAccount) {
        setRegisteredEmail(data.user?.email || invite?.email || "");
        setVerificationToken(data.verificationToken || token);
        setVerificationStep(true);
        setVerificationCode("");
        setResendSeconds(60);
        toast({ title: "Accept your invitation", description: "Enter the latest six-digit email code to confirm the invitation." });
        return;
      }
      setRegisteredEmail(data.user?.email || invite?.email || "");
      setVerificationResult({ success: true, requiresSignIn: false, nextPath: data.nextPath || (data.sharedMember ? "/family-access" : "/"), sharedMember: !!data.sharedMember });
      setVerified(true);
    },
    onError: (error: Error) => setErrorMessage(serverMessage(error, "We couldn’t accept this invitation. Please try again.")),
  });

  const verifyMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/family-invite/${verificationToken}/verify-email`, {
        code: verificationCode.trim(),
        consent,
      });
      return response.json() as Promise<VerifyResult>;
    },
    onSuccess: result => {
      setErrorMessage("");
      setVerificationResult(result);
      setEmailConfirmed(true);
      setVerified(true);
      toast({ title: "Invitation accepted", description: "Your email is confirmed. Continue to the next step when you’re ready." });
    },
    onError: (error: Error) => {
      setErrorMessage(serverMessage(error, "That code could not be confirmed. Check the latest email code and try again."));
      setVerificationCode("");
    },
  });
  const resendMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/family-invite/${verificationToken}/resend-code`, {});
      return response.json();
    },
    onSuccess: () => {
      setErrorMessage("");
      setVerificationCode("");
      setResendSeconds(60);
      toast({ title: "A new code was requested", description: "Only the latest code will work. Check your email." });
    },
    onError: (error: Error) => setErrorMessage(serverMessage(error, "A new code could not be sent. Please wait and try again.")),
  });

  const handleRegister = (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    if (existingAccount && !termsAccepted) { setErrorMessage("Accept the Terms and acknowledge the Privacy Policy to continue."); return; }
    const problem = existingAccount ? null : signupProblem({ ...values, email: invite?.email || "" }, termsAccepted);
    if (problem) { setErrorMessage(`${problem.title}. ${problem.description}`); return; }
    registerMutation.mutate();
  };
  const handleVerify = (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    if (!/^\d{6}$/.test(verificationCode)) { setErrorMessage("Enter the six-digit code from the latest email."); return; }
    verifyMutation.mutate();
  };
  const continuePath = verificationResult?.requiresSignIn ? "/login" : verificationResult?.nextPath || (verificationResult?.sharedMember ? "/family-access" : "/");
  const nextLabel = verificationResult?.requiresSignIn
    ? "Sign in to continue"
    : continuePath === "/family-access" ? "Continue to verify my identity" : "Go to my account";

  const access = {
    title: "Three steps to case access",
    items: ["Accept the invitation and confirm your email", "Verify your identity", "Review and accept the case owner's sharing permission"],
  };
  const steps = ["Invitation", "Identity", "Permission"];
  const eyebrow = "Family invitation";

  if (!token) return (
    <AuthPage eyebrow={eyebrow} heading={<>Invitation link <em>unavailable</em></>} aside={access}
      lede="This invitation link is missing or invalid. Ask the case owner for a new one."
      links={<p>Already have an account? <Link href="/login">Sign in</Link></p>}>{null}</AuthPage>
  );
  if (inviteQuery.isLoading) return (
    <AuthPage eyebrow={eyebrow} heading={<>Opening your <em>invitation</em></>} aside={access} lede="This will only take a moment.">
      <Loader2 className="h-6 w-6 animate-spin" role="status" aria-label="Checking your invitation" />
    </AuthPage>
  );
  if (inviteQuery.isError || !invite) return (
    <AuthPage eyebrow={eyebrow} heading={<>We couldn't open this <em>invitation</em></>} aside={access}
      lede={<span role="alert">{(inviteQuery.error as Error)?.message || "This invitation is no longer valid."}</span>}
      links={<p>Contact the case owner or our care team for help: <a href="tel:8885572083">888-557-2083</a></p>}>
      <Button size="lg" className="sal-button" onClick={() => inviteQuery.refetch()}>Try again</Button>
    </AuthPage>
  );

  const ownerPermission = invite.sharingAuthorized
    ? "The case owner has signed the sharing permission. You'll need to review and accept it too."
    : "The case owner hasn't signed the sharing permission yet. Access stays restricted until you've both accepted it.";

  if (verified) return (
    <AuthPage eyebrow={eyebrow} steps={steps} currentStep={1} aside={access}
      heading={emailConfirmed ? <>Your email is <em>confirmed</em></> : <>You're ready to <em>continue</em></>}
      lede={<>You've accepted the invitation as <strong>{registeredEmail || invite.email}</strong>.</>}>
      <div className="sal-auth-form" data-testid="family-invitation-success">
        {verificationResult?.requiresSignIn ? (
          <p className="sal-auth-note" data-testid="family-signin-required">
            <strong>Sign in to continue.</strong> Use your usual password and sign-in code. If you're signed in as someone else, sign out first, then open this invitation again.
          </p>
        ) : (
          <p className="sal-auth-note"><strong>Next, verify your identity.</strong> Private case information stays locked until you do. {ownerPermission}</p>
        )}
        <Button size="lg" className="sal-button" onClick={() => { window.location.assign(continuePath); }} data-testid="button-family-continue">{nextLabel} <ArrowRight aria-hidden="true" /></Button>
      </div>
    </AuthPage>
  );

  const error = errorMessage && <p role="alert" className="text-sm font-medium text-destructive" data-testid="family-registration-error">{errorMessage}</p>;

  if (verificationStep) return (
    <AuthPage eyebrow={eyebrow} steps={steps} currentStep={0} aside={access}
      heading={<>Check your <em>email</em></>}
      lede={<>Enter the six-digit code we sent to <strong>{registeredEmail}</strong> to accept the invitation.</>}>
      <form onSubmit={handleVerify} className="sal-auth-form" data-testid="family-email-verification">
        <CodeInput value={verificationCode} onChange={setVerificationCode} disabled={verifyMutation.isPending} testId="input-family-verification-code" />
        <p className="sal-auth-hint">
          Only the newest code works. {resendSeconds > 0 ? `You can ask for another in ${resendSeconds}s.` : (
            <button type="button" className="sal-auth-inline" onClick={() => resendMutation.mutate()} disabled={resendMutation.isPending || verifyMutation.isPending} data-testid="button-resend-family-code">
              {resendMutation.isPending ? "Sending…" : "Send a new code"}
            </button>
          )}
        </p>
        {error}
        <SubmitButton pending={verifyMutation.isPending} pendingLabel="Confirming…" disabled={verificationCode.length !== 6} data-testid="button-confirm-family-email">Confirm and accept invitation</SubmitButton>
        <p className="sal-auth-note">{ownerPermission}</p>
      </form>
    </AuthPage>
  );

  return (
    <AuthPage eyebrow={eyebrow} steps={steps} currentStep={0} aside={access}
      heading={existingAccount ? <>Accept your <em>invitation</em></> : <>Create your <em>account</em></>}
      lede={<>You've been invited to join the case for <strong>{invite.deceasedName}</strong>.</>}
      links={!existingAccount && <p>Already have an account? <Link href="/login" data-testid="link-go-to-login">Sign in</Link></p>}>
      <form onSubmit={handleRegister} className="sal-auth-form" data-testid="family-register-card">
        <div className="sal-auth-note">
          <p>Invitation for <strong className="break-all">{invite.email}</strong></p>
          {invite.registrationReference && <p className="mt-1 break-all" data-testid="family-registration-reference">Registration reference: {invite.registrationReference}</p>}
          <p className="mt-2">{ownerPermission}</p>
        </div>
        {existingAccount
          ? <p className="sal-auth-hint">You already have an account, so your password, name and sign-in settings stay the same. We'll email you a code to confirm it's you.</p>
          : <SignupFields values={values} onChange={setValues} showEmail={false} />}
        <SignupConsent idPrefix="invited-family" termsAccepted={termsAccepted} onTermsChange={setTermsAccepted} communicationsConsent={communicationsConsent} onCommunicationsChange={setCommunicationsConsent} />
        {error}
        <SubmitButton pending={registerMutation.isPending} pendingLabel="Accepting your invitation…" data-testid="button-create-family-account">
          {existingAccount ? "Accept and email me a code" : "Create my account"}
        </SubmitButton>
      </form>
    </AuthPage>
  );
}
