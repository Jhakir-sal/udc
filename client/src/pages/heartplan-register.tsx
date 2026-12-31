import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Loader2, Heart, CheckCircle2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest } from "@/lib/queryClient";
import { HEARTPLAN_SIGNUP_SOURCE } from "@shared/heartPlanConsent";
import { SignupConsent } from "@/components/signup-consent";
import { OrsaLegacyRegistrationCountdown } from "@/components/orsa-legacy-offer";
import { PrudentialRegistrationNotice } from "@/components/prudential-registration-notice";
import { PrudentialLifeInsuranceSuggestion } from "@/components/prudential-life-insurance-suggestion";
import { AuthPage } from "@/components/auth-page";
import { EmailCodeEntry, SignupFields, SubmitButton, emptySignup, signupProblem } from "@/components/signup-form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIFE_INSURANCE_COVERAGE_OPTIONS, type LifeInsuranceCoverage } from "@shared/heartPlanLifeInsurance";
import { PRUDENTIAL_ACCESS_MESSAGE, PRUDENTIAL_FREE_ACCESS_DAYS } from "@shared/prudentialOffer";
import prudentialLogo from "@/assets/prudential-logo.svg";
import salLogo from "@assets/logo-horizontal.png";
import "./heartplan-register-prudential.css";

export default function HeartPlanRegister() {
  const signupParams = new URLSearchParams(window.location.search);
  const showPrudentialOffer = signupParams.get("partner") === "prudential";
  const showOrsaOffer = !showPrudentialOffer && signupParams.get("orsa_offer") === "1";
  const { toast } = useToast();
  const [values, setValues] = useState(emptySignup);
  const [codeEntry, setCodeEntry] = useState(0);
  const [newRegistrationToken, setRegistrationToken] = useState("");
  const [verified, setVerified] = useState(false);
  const [policyBundleAccepted, setPolicyBundleAccepted] = useState(false);
  const [communicationsConsent, setCommunicationsConsent] = useState(false);
  const [lifeInsuranceCoverage, setLifeInsuranceCoverage] = useState<LifeInsuranceCoverage | "">("");
  const { data: pendingRegistration, isLoading: pendingLoading, isError: pendingError, refetch: retryPending } =
    useQuery<{ pending: boolean; registrationToken?: string; email?: string }>({
      queryKey: ["/api/auth/pending-heartplan-registration"],
      staleTime: 0,
    });
  const registrationToken = newRegistrationToken || pendingRegistration?.registrationToken || "";
  const verificationStep = !!registrationToken;
  const partnerBrand = showPrudentialOffer ? (
    <div className="pr-signup-brands" aria-label="Prudential and Steps After Life partnership">
      <img className="pr-signup-prudential-logo" src={prudentialLogo} alt="Prudential" />
      <span className="pr-signup-brand-divider" aria-hidden="true" />
      <img className="pr-signup-sal-logo" src={salLogo} alt="Steps After Life" />
    </div>
  ) : null;

  const registerMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/heartplan/register", {
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        password: values.password,
        ...(lifeInsuranceCoverage ? { lifeInsuranceCoverage } : {}),
        consent: {
          termsAccepted: policyBundleAccepted,
          privacyAcknowledged: policyBundleAccepted,
          communicationsConsent,
          source: HEARTPLAN_SIGNUP_SOURCE,
        },
      });
      return res.json();
    },
    onSuccess: (data: any) => {
      setRegistrationToken(data.registrationToken);
      toast({ title: "Check your email", description: "We've sent a 6-digit verification code to your email address." });
    },
    onError: (error: any) => {
      toast({ title: "Registration failed", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  const verifyMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/auth/verify-email", { registrationToken, code });
      return res.json();
    },
    onSuccess: () => {
      setVerified(true);
      toast({ title: "Email verified!", description: "Welcome to HeartPlan. Taking you to your planning workspace..." });
       setTimeout(() => { window.location.href = "/heartplan/welcome"; }, 1200);
    },
    onError: (error: any) => {
      toast({ title: "Verification failed", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
      setCodeEntry((entry) => entry + 1);
    },
  });

  const resendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/resend-verification", { registrationToken });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Code re-sent", description: "A new verification code is on its way." });
    },
    onError: (error: any) => {
      toast({ title: "Could not resend", description: serverMessage(error, "Please wait a moment and try again."), variant: "destructive" });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = signupProblem(values, policyBundleAccepted);
    if (problem) {
      toast({ ...problem, variant: "destructive" });
      return;
    }
    registerMutation.mutate();
  };

  if (pendingLoading) {
    return <main className={`flex items-center justify-center px-4 ${showPrudentialOffer ? "pr-signup pr-signup-state" : ""}`}>
      {showPrudentialOffer ? (
        <div className="pr-signup-state-card">
          {partnerBrand}
          <div className="pr-signup-loading-mark"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading registration" /></div>
          <p>Preparing your private planning space…</p>
        </div>
      ) : <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Loading registration" />}
    </main>;
  }
  if (pendingError && !newRegistrationToken) {
    return <main className={`flex flex-col items-center justify-center gap-4 px-4 text-center ${showPrudentialOffer ? "pr-signup pr-signup-state" : ""}`}>
      {showPrudentialOffer && partnerBrand}
      <div className={showPrudentialOffer ? "pr-signup-state-card" : ""}>
        <p>We couldn't check your registration. Please try again.</p>
        <Button onClick={() => retryPending()}>Try again</Button>
      </div>
    </main>;
  }

  const sentTo = values.email || pendingRegistration?.email;
  const signupForm = (
    <form onSubmit={handleSubmit} className="sal-auth-form grid gap-4">
      <SignupFields values={values} onChange={setValues} />
      <div className="sal-auth-field grid gap-2" data-testid="field-life-insurance-coverage">
        <Label htmlFor="life-insurance-coverage">Life insurance coverage <span className="font-normal text-muted-foreground">(optional)</span></Label>
        <Select value={lifeInsuranceCoverage} onValueChange={(value) => setLifeInsuranceCoverage(value as LifeInsuranceCoverage)}>
          <SelectTrigger id="life-insurance-coverage" data-testid="select-life-insurance-coverage" aria-describedby="life-insurance-privacy">
            <SelectValue placeholder="Choose an answer, or leave blank" />
          </SelectTrigger>
          <SelectContent>
            {LIFE_INSURANCE_COVERAGE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id="life-insurance-privacy" className="sal-auth-hint text-sm text-muted-foreground">
          This helps tailor optional planning suggestions. It is not shared with Prudential.
        </p>
        <PrudentialLifeInsuranceSuggestion coverage={lifeInsuranceCoverage} />
      </div>
      <SignupConsent idPrefix="heartplan" termsAccepted={policyBundleAccepted} onTermsChange={setPolicyBundleAccepted} communicationsConsent={communicationsConsent} onCommunicationsChange={setCommunicationsConsent} />
      <SubmitButton pending={registerMutation.isPending} pendingLabel="Creating your HeartPlan…" data-testid="button-register">
        {showPrudentialOffer ? `Start my ${PRUDENTIAL_FREE_ACCESS_DAYS} days free` : "Create my HeartPlan"}
      </SubmitButton>
    </form>
  );
  const codeForm = (
    <EmailCodeEntry key={codeEntry} pending={verifyMutation.isPending} onComplete={(code) => verifyMutation.mutate(code)}
      onResend={() => resendMutation.mutate()} resending={resendMutation.isPending} testIdPrefix="input-code" resendTestId="button-resend-code" />
  );

  // Partner sign-ups keep their co-branded page around the same form.
  if (showPrudentialOffer) {
    return (
      <main className="flex items-center justify-center px-4 py-8 sm:p-6 pr-signup">
        <div className="w-full max-w-lg space-y-7 pr-signup-content">
          <div className="flex flex-col items-center gap-3 pr-signup-intro">
            {partnerBrand}
            <div className="pr-signup-heartplan">
              <Heart className="h-5 w-5" aria-hidden="true" />
              <span>HeartPlan</span>
            </div>
            <p className="max-w-md text-center text-base leading-7">A private, reassuring place to make a clear plan for the people you love.</p>
          </div>
          <PrudentialRegistrationNotice />
          {verified ? (
            <Card className="pr-signup-card pr-signup-success">
              <CardContent className="pt-6 flex flex-col items-center gap-3 text-center">
                <CheckCircle2 className="h-10 w-10" />
                <p className="font-medium">Your email is confirmed.</p>
                <p className="text-sm">Opening your HeartPlan now.</p>
                <p className="pr-signup-terms">{PRUDENTIAL_ACCESS_MESSAGE} No offer review is required, and the offer does not expire.</p>
              </CardContent>
            </Card>
          ) : (
            <Card className="pr-signup-card">
              <CardHeader>
                <CardTitle className="pr-signup-card-title">{verificationStep ? "Check your email" : `Start your ${PRUDENTIAL_FREE_ACCESS_DAYS} days free`}</CardTitle>
                <CardDescription className="pr-signup-card-description">
                  {verificationStep ? <>Enter the six-digit code we sent to <strong>{sentTo}</strong>.</> : "Your plan is private unless you choose to share it."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {verificationStep ? codeForm : signupForm}
                <p className="mt-4 text-center text-sm">{verificationStep ? "Already verified?" : "Already have an account?"} <a href="/login" className="font-medium underline underline-offset-4">Sign in</a></p>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    );
  }

  return (
    <AuthPage
      eyebrow="HeartPlan"
      heading={verified ? <>You're <em>all set</em></> : verificationStep ? <>Check your <em>email</em></> : <>Create your <em>HeartPlan</em></>}
      lede={verified ? "Your email is confirmed. Opening your HeartPlan now."
        : verificationStep ? <>Enter the six-digit code we sent to <strong>{sentTo}</strong>.</>
        : "Make a clear plan for the people you love. It's free to begin, and you can change it whenever you need to."}
      steps={["Account", "Email", "Your plan"]}
      currentStep={verified ? 2 : verificationStep ? 1 : 0}
      aside={{ title: "In your HeartPlan", items: [
        "Your wishes and important documents in one place",
        "Messages for the people you choose",
        "Private unless you choose to share it",
      ] }}
      links={!verified && (verificationStep
        ? <p>Already verified? <a href="/login">Sign in</a></p>
        : <>
            <p>Already have an account? <a href="/login">Sign in</a></p>
            <p>Has someone died? <a href="/register">Create a family account instead</a></p>
            <p>Facing the final weeks of a loved one's life? <a href="/end-of-life-concierge">Learn about End-of-Life Concierge support</a></p>
          </>)}
    >
      {showOrsaOffer && !verified && <div className="mb-6"><OrsaLegacyRegistrationCountdown /></div>}
      {verified ? <Loader2 className="h-6 w-6 animate-spin" aria-label="Opening your HeartPlan" /> : verificationStep ? codeForm : signupForm}
    </AuthPage>
  );
}
