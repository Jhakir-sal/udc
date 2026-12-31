import { useState, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ArrowRight, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { AuthPage } from "@/components/auth-page";
import { CodeInput, PhoneField, SubmitButton } from "@/components/signup-form";

type VerificationStep = "phone" | "verify-phone" | "id-verification" | "complete";

export default function CompleteVerification() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  
  const [step, setStep] = useState<VerificationStep>("phone");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [verificationCode, setVerificationCode] = useState("");

  useEffect(() => {
    if (user) {
      if (user.phoneVerified) {
        setStep(user.idVerificationStatus === "verified" ? "complete" : "id-verification");
      } else if (!user.phoneVerified) {
        setStep("phone");
        if (user.phoneNumber) {
          setPhoneNumber(user.phoneNumber.replace(/^\+1/, ""));
        }
      }
    }
  }, [user]);

  // Each role has its own dashboard, chosen by the server.
  const dashboard = user?.destination || "/";
  useEffect(() => {
    if (step !== "complete") return;
    const timer = window.setTimeout(() => window.location.assign(dashboard), 2000);
    return () => window.clearTimeout(timer);
  }, [step, dashboard]);

  // The server only learns the result by asking Stripe, so keep asking after the
  // visitor returns instead of making them start again.
  const idCheckPending = step === "id-verification" && user?.idVerificationStatus === "pending";
  useEffect(() => {
    if (!idCheckPending || !user?.id) return;
    const check = async () => {
      try {
        const response = await apiRequest("GET", `/api/auth/id-verification-status/${user.id}`);
        const { status } = await response.json();
        if (status !== "pending") queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      } catch {
        // Try again on the next round.
      }
    };
    check();
    const timer = window.setInterval(check, 5000);
    return () => window.clearInterval(timer);
  }, [idCheckPending, user?.id]);

  const sendPhoneVerificationMutation = useMutation({
    mutationFn: async (data: { phoneNumber: string }) => {
      const response = await apiRequest("POST", "/api/auth/send-verification-to-existing-user", data);
      return response.json();
    },
    onSuccess: () => {
      setStep("verify-phone");
      setVerificationCode("");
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

  const verifyPhoneMutation = useMutation({
    mutationFn: async (data: { code: string }) => {
      const response = await apiRequest("POST", "/api/auth/verify-phone-existing-user", data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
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

  const startIdVerificationMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/auth/create-id-verification-existing-user", {});
      return response.json();
    },
    onSuccess: (data: any) => {
      if (data.alreadyVerified) {
        toast({
          title: "Already verified",
          description: "Your identity is already verified — no need to do it again.",
        });
        queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
        window.location.assign(dashboard);
      } else if (data.url) {
        window.location.href = data.url;
      } else if (data.devMode) {
        toast({
          title: "Development Mode",
          description: "ID verification will auto-complete in 5 seconds.",
        });
        setTimeout(() => {
          queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
          window.location.assign(dashboard);
        }, 5000);
      }
    },
    onError: (error: any) => {
      toast({
        title: "Verification failed",
        description: serverMessage(error, "Could not start ID verification"),
        variant: "destructive",
      });
    },
  });

  const handleSendCode = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = phoneNumber.replace(/\D/g, "");
    if (cleaned.length !== 10) {
      toast({
        title: "Invalid phone number",
        description: "Please enter a valid 10-digit US phone number",
        variant: "destructive",
      });
      return;
    }
    sendPhoneVerificationMutation.mutate({ phoneNumber: `+1${cleaned}` });
  };

  const handleVerifyPhone = (e: React.FormEvent) => {
    e.preventDefault();
    verifyPhoneMutation.mutate({ code: verificationCode });
  };

  const heading = {
    "phone": { title: <>Add your <em>phone</em></>, lede: `${user?.firstName ? `Hi ${user.firstName}. ` : ""}We'll text you a code. It makes signing in safer.` },
    "verify-phone": { title: <>Check your <em>texts</em></>, lede: <>Enter the six-digit code we sent to <strong>{phoneNumber}</strong>.</> },
    "id-verification": idCheckPending
      ? { title: <>We're checking <em>your ID</em></>, lede: "This usually takes a minute or two. This page updates by itself." }
      : { title: <>Confirm it's <em>you</em></>, lede: user?.idVerificationStatus === "failed"
          ? "Your last ID check didn't go through. You can try again, or call us for help."
          : "Stripe Identity checks your ID, which helps protect your loved one's information." },
    "complete": { title: <>You're <em>all set</em></>, lede: "Your phone and identity are confirmed. Taking you to your dashboard…" },
  }[step];

  return (
    <AuthPage
      eyebrow="Finish setting up"
      heading={heading.title}
      lede={heading.lede}
      steps={["Phone", "Identity"]}
      currentStep={{ "phone": 0, "verify-phone": 0, "id-verification": 1, "complete": 2 }[step]}
      aside={{ title: "Why we ask", items: [
        "We handle sensitive accounts and documents",
        "It helps make sure only the right people can act for your loved one",
        <>Need a hand? Call <a href="tel:8885572083">888-557-2083</a></>,
      ] }}
      links={<>
        {step === "verify-phone" && <p>Wrong number? <button type="button" className="sal-auth-inline" onClick={() => setStep("phone")}>Use a different one</button></p>}
        <p>Not {user?.email || "you"}? <button type="button" className="sal-auth-inline" onClick={() => logout()}>Sign out</button></p>
      </>}
    >
      {step === "phone" && (
        <form onSubmit={handleSendCode} className="sal-auth-form">
          <PhoneField value={phoneNumber} onChange={setPhoneNumber} />
          <SubmitButton pending={sendPhoneVerificationMutation.isPending} pendingLabel="Sending your code…" data-testid="button-send-code">Text me a code</SubmitButton>
        </form>
      )}

      {step === "verify-phone" && (
        <form onSubmit={handleVerifyPhone} className="sal-auth-form">
          <CodeInput value={verificationCode} onChange={setVerificationCode} testId="input-verification-code" />
          <p className="sal-auth-hint">
            Didn't get it?{" "}
            <button type="button" className="sal-auth-inline" disabled={sendPhoneVerificationMutation.isPending} onClick={() => handleSendCode()}>Send a new code</button>
          </p>
          <SubmitButton pending={verifyPhoneMutation.isPending} pendingLabel="Checking your code…" disabled={verificationCode.length !== 6} data-testid="button-verify-code">Confirm my phone</SubmitButton>
        </form>
      )}

      {step === "id-verification" && (
        <div className="sal-auth-form">
          {idCheckPending && <p className="sal-auth-note flex items-center gap-2" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Waiting for the result…</p>}
          {idCheckPending ? (
            <p className="sal-auth-hint">
              Didn't finish? <button type="button" className="sal-auth-inline" disabled={startIdVerificationMutation.isPending} onClick={() => startIdVerificationMutation.mutate()} data-testid="button-start-id-verification">Start the ID check again</button>
            </p>
          ) : (
            <SubmitButton type="button" onClick={() => startIdVerificationMutation.mutate()} pending={startIdVerificationMutation.isPending} pendingLabel="Starting…" data-testid="button-start-id-verification">Verify my identity</SubmitButton>
          )}
        </div>
      )}

      {step === "complete" && (
        <Button size="lg" className="sal-button" onClick={() => { window.location.assign(dashboard); }}>Go to my dashboard <ArrowRight aria-hidden="true" /></Button>
      )}
    </AuthPage>
  );
}
