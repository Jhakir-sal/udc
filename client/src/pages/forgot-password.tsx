import { useState } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowRight } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest } from "@/lib/queryClient";
import { AuthPage } from "@/components/auth-page";
import { EmailCodeEntry, NewPasswordFields, SubmitButton, passwordProblem } from "@/components/signup-form";

type ResetStep = "email" | "code" | "newPassword" | "success";

export default function ForgotPassword() {
  const { toast } = useToast();
  const [step, setStep] = useState<ResetStep>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [codeEntry, setCodeEntry] = useState(0);

  const requestResetMutation = useMutation({
    mutationFn: async (data: { email: string }) => {
      const response = await apiRequest("POST", "/api/auth/forgot-password", data);
      return response.json();
    },
    onSuccess: () => {
      setStep("code");
      setCodeEntry((entry) => entry + 1);
      toast({
        title: "Check your email",
        description: "If an account exists with this email, we've sent a 6-digit reset code.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Request failed",
        description: serverMessage(error, "Unable to process your request"),
        variant: "destructive",
      });
    },
  });

  const verifyCodeMutation = useMutation({
    mutationFn: async (data: { email: string; code: string }) => {
      const response = await apiRequest("POST", "/api/auth/verify-reset-code", data);
      return response.json();
    },
    onSuccess: () => {
      setStep("newPassword");
      toast({
        title: "Code verified",
        description: "Please enter your new password.",
      });
    },
    onError: (error: any) => {
      setCodeEntry((entry) => entry + 1);
      toast({
        title: "Verification failed",
        description: serverMessage(error, "Invalid or expired reset code"),
        variant: "destructive",
      });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async (data: { email: string; code: string; newPassword: string }) => {
      const response = await apiRequest("POST", "/api/auth/reset-password", data);
      return response.json();
    },
    onSuccess: () => {
      setStep("success");
      toast({
        title: "Password reset successful",
        description: "You can now sign in with your new password.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Reset failed",
        description: serverMessage(error, "Unable to reset password"),
        variant: "destructive",
      });
    },
  });

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    requestResetMutation.mutate({ email });
  };

  const handleCode = (entered: string) => {
    setCode(entered);
    verifyCodeMutation.mutate({ email, code: entered });
  };

  const handleResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(newPassword, confirmPassword);
    if (problem) {
      toast({ ...problem, variant: "destructive" });
      return;
    }
    resetPasswordMutation.mutate({ email, code, newPassword });
  };

  const heading = {
    email: { title: <>Reset your <em>password</em></>, lede: "Enter your email address, and we'll send you a six-digit code." },
    code: { title: <>Check your <em>email</em></>, lede: <>If <strong>{email}</strong> has an account, we've sent it a six-digit code.</> },
    newPassword: { title: <>Choose a new <em>password</em></>, lede: "You'll use it the next time you sign in." },
    success: { title: <>You're <em>all set</em></>, lede: "Your password has been changed. You can sign in with it now." },
  }[step];

  return (
    <AuthPage
      eyebrow="Account help"
      heading={heading.title}
      lede={heading.lede}
      aside={{ title: "Can't find the code?", items: [
        "Check your spam or junk folder",
        "Make sure it's the email you signed up with",
        <>Still stuck? Call <a href="tel:8885572083">888-557-2083</a></>,
      ] }}
      links={step !== "success" && <>
        {step === "code" && <p>Wrong address? <button type="button" className="sal-auth-inline" onClick={() => { setStep("email"); setCode(""); }} data-testid="button-change-email">Use a different email</button></p>}
        <p>Remembered it? <Link href="/login" data-testid="button-back-login">Back to sign in</Link></p>
      </>}
    >
      {step === "email" && (
        <form onSubmit={handleEmailSubmit} className="sal-auth-form">
          <div className="sal-auth-field">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="input-reset-email" />
          </div>
          <SubmitButton pending={requestResetMutation.isPending} pendingLabel="Sending your code…" data-testid="button-send-reset">Send me a code</SubmitButton>
        </form>
      )}

      {step === "code" && (
        <EmailCodeEntry key={codeEntry} pending={verifyCodeMutation.isPending} onComplete={handleCode}
          onResend={() => requestResetMutation.mutate({ email })} resending={requestResetMutation.isPending} testIdPrefix="input-reset-code" resendTestId="button-resend-code" />
      )}

      {step === "newPassword" && (
        <form onSubmit={handleResetSubmit} className="sal-auth-form">
          <NewPasswordFields label="New password" password={newPassword} confirmPassword={confirmPassword} onPasswordChange={setNewPassword} onConfirmChange={setConfirmPassword} />
          <SubmitButton pending={resetPasswordMutation.isPending} pendingLabel="Saving…" data-testid="button-reset-password">Save my new password</SubmitButton>
        </form>
      )}

      {step === "success" && (
        <Button asChild size="lg" className="sal-button"><Link href="/login" data-testid="button-go-login">Go to sign in <ArrowRight aria-hidden="true" /></Link></Button>
      )}
    </AuthPage>
  );
}
