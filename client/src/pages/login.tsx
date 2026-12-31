import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest } from "@/lib/queryClient";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { AuthPage } from "@/components/auth-page";
import { CodeInput, PasswordInput, SubmitButton } from "@/components/signup-form";

type LoginStep = "credentials" | "2fa";

function destinationClass(destination: unknown): "home" | "heartplan_advisor" | "other" {
  if (window.location.pathname.startsWith("/heartplan/advisor/")) return "heartplan_advisor";
  return destination === "/" || destination === "/heartplan" ? "home" : "other";
}

export default function Login() {
  const { toast } = useToast();
  const [step, setStep] = useState<LoginStep>("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [entraEnabled, setEntraEnabled] = useState(false);
  useEffect(() => {
    if (window.location.pathname !== "/auth/complete") return;
    fetch("/api/auth/mfa-status", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (data.requires2FA) {
          applyMfaDelivery(data);
          setStep("2fa");
        }
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/providers")
      .then((response) => {
        if (!response.ok) throw new Error(`Provider request failed (${response.status})`);
        return response.json();
      })
      .then((providers) => {
        if (active) setEntraEnabled(providers.entraId === true);
      })
      .catch((error) => console.error("Could not load sign-in providers:", error));
    return () => { active = false; };
  }, []);

  const [showPassword, setShowPassword] = useState(false);
  const [codeSentVia, setCodeSentVia] = useState<"sms" | "email">("email");
  const [codeDestination, setCodeDestination] = useState("");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [smsAvailable, setSmsAvailable] = useState(false);
  const [emailAvailable, setEmailAvailable] = useState(false);

  function applyMfaDelivery(data: any) {
    setCodeSentVia(data.sentVia === "sms" ? "sms" : "email");
    setCodeDestination(data.destination || "");
    setDeliveryNote(data.deliveryNote || "");
    setSmsAvailable(data.smsAvailable === true);
    setEmailAvailable(data.emailAvailable === true);
  }

  const loginMutation = useMutation({
    mutationFn: async (data: { email: string; password: string }) => {
      const response = await apiRequest("POST", "/api/auth/login", data);
      return response.json();
    },
    onSuccess: (data: any) => {
      if (data.requires2FA) {
        const via = data.sentVia === "sms" ? "sms" : "email";
        applyMfaDelivery(data);
        setStep("2fa");
        toast({
          title: "Verification code requested",
          description:
            via === "sms"
              ? "Please check your phone for a text message with the verification code."
              : "Please check your email for the verification code.",
        });
      } else {
        trackAnalyticsEvent("login_success", {
          auth_path: "password",
          destination_class: destinationClass(data.destination || "/"),
        });
        toast({
          title: "Login successful",
          description: "Welcome back!",
        });
        window.location.href = window.location.pathname.startsWith("/heartplan/advisor/")
          ? `${window.location.pathname}${window.location.search}`
          : data.destination || "/";
      }
    },
    onError: (error: any) => {
      toast({
        title: "Login failed",
        description: serverMessage(error, "Invalid email or password"),
        variant: "destructive",
      });
    },
  });

  const verify2FAMutation = useMutation({
    mutationFn: async (data: { code: string }) => {
      const response = await apiRequest("POST", "/api/auth/verify-2fa", data);
      return response.json();
    },
    onSuccess: (data: any) => {
      trackAnalyticsEvent("login_success", {
        auth_path: "two_factor",
        destination_class: destinationClass(data.destination || "/"),
      });
      toast({
        title: "Verification successful",
        description: "Welcome back!",
      });
      window.location.href = window.location.pathname.startsWith("/heartplan/advisor/")
        ? `${window.location.pathname}${window.location.search}`
        : data.destination || "/";
    },
    onError: (error: any) => {
      toast({
        title: "Verification failed",
        description: serverMessage(error, "Invalid or expired code"),
        variant: "destructive",
      });
    },
  });

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loginMutation.mutate({ email, password });
  };

  const handle2FASubmit = (e: React.FormEvent) => {
    e.preventDefault();
    verify2FAMutation.mutate({ code: verificationCode });
  };

  const resendMutation = useMutation({
    mutationFn: async (channel: "sms" | "email") => {
      const response = await apiRequest("POST", "/api/auth/resend-2fa", { channel });
      return response.json();
    },
    onSuccess: (data: any) => {
      const via = data.sentVia === "sms" ? "sms" : "email";
      applyMfaDelivery(data);
      setVerificationCode("");
      toast({
        title: "New code requested",
        description: via === "sms" ? "Check your phone for a text message." : "Check your email for the new code.",
      });
    },
    onError: (error: any) => toast({
      title: "Could not resend code",
      description: serverMessage(error, "Please wait and try again."),
      variant: "destructive",
    }),
  });

  const byText = codeSentVia === "sms";
  return (
    <AuthPage
      eyebrow="Sign in"
      heading={step === "credentials" ? <>Welcome <em>back</em></> : <>Confirm it's <em>you</em></>}
      lede={step === "credentials" ? "Enter your email and password to continue."
        : byText ? `Enter the code we texted to ${codeDestination || "your verified phone"}.`
        : `Enter the code we emailed to ${codeDestination || "your verified email"}.`}
      aside={{ title: "One place to sign in", items: [
        "Family, HeartPlan, team and funeral home accounts all sign in here",
        "Prefer text codes? Verify your phone in Account settings, then turn on two-factor sign-in",
        <>Need a hand? Call <a href="tel:8885572083">888-557-2083</a></>,
      ] }}
      links={step === "credentials" && <p>Don't have an account? <a href="/get-started" data-testid="link-register">Create an account</a></p>}
    >
      {step === "credentials" && (
        <form onSubmit={handleLoginSubmit} className="sal-auth-form">
          <div className="sal-auth-field">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="input-email" />
          </div>
          <div className="sal-auth-field">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="password">Password</Label>
              <a href="/forgot-password" className="sal-auth-inline text-sm" data-testid="link-forgot-password">Forgot password?</a>
            </div>
            <PasswordInput id="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required data-testid="input-password"
              show={showPassword} onToggle={() => setShowPassword(!showPassword)} />
          </div>
          <SubmitButton pending={loginMutation.isPending} pendingLabel="Signing you in…" data-testid="button-login-submit">Sign in</SubmitButton>
          {entraEnabled && (
            <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => (window.location.href = "/api/login")} data-testid="button-sso-login">
              Sign in with SSO
            </Button>
          )}
        </form>
      )}

      {step === "2fa" && (
        <form onSubmit={handle2FASubmit} className="sal-auth-form">
          {deliveryNote && <p className="sal-auth-note" data-testid="mfa-delivery-note">{deliveryNote}</p>}
          <CodeInput value={verificationCode} onChange={setVerificationCode} testId="input-otp" />
          <p className="sal-auth-hint">Only the newest code works. Codes expire after 10 minutes.</p>
          <SubmitButton pending={verify2FAMutation.isPending} pendingLabel="Checking your code…" disabled={verificationCode.length !== 6} data-testid="button-verify-2fa">Continue</SubmitButton>
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
            <button type="button" className="sal-auth-inline" onClick={() => resendMutation.mutate(codeSentVia)} disabled={resendMutation.isPending} data-testid="button-resend-2fa">
              {resendMutation.isPending ? "Sending…" : "Send a new code"}
            </button>
            {(byText ? emailAvailable : smsAvailable) && (
              <button type="button" className="sal-auth-inline" disabled={resendMutation.isPending || verify2FAMutation.isPending}
                onClick={() => resendMutation.mutate(byText ? "email" : "sms")} data-testid="button-switch-mfa-channel">
                {byText ? "Email it instead" : "Text it instead"}
              </button>
            )}
            <button type="button" className="sal-auth-inline" onClick={() => setStep("credentials")} data-testid="button-back-login">Back to sign in</button>
          </div>
        </form>
      )}
    </AuthPage>
  );
}
