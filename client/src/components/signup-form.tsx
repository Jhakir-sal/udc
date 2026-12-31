import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { formatPhone } from "@/lib/utils";

export interface SignupValues {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export const emptySignup: SignupValues = { firstName: "", lastName: "", email: "", password: "", confirmPassword: "" };

/** The server applies the same length and special-character rules. */
export function passwordProblem(password: string, confirmPassword: string): { title: string; description: string } | null {
  if (password.length < 12) {
    return { title: "Password too short", description: "Use at least 12 characters." };
  }
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    return { title: "Password needs a special character", description: "Include at least one, such as ! or ?." };
  }
  if (password !== confirmPassword) {
    return { title: "Passwords don't match", description: "Please re-enter your password." };
  }
  return null;
}

/** First problem to show the visitor, or null when the details can be submitted. */
export function signupProblem(values: SignupValues, termsAccepted: boolean): { title: string; description: string } | null {
  if (!values.firstName.trim() || !values.lastName.trim() || !values.email.trim()) {
    return { title: "Missing information", description: "Please fill in your name and email." };
  }
  const password = passwordProblem(values.password, values.confirmPassword);
  if (password) return password;
  if (!termsAccepted) {
    return { title: "Agreement required", description: "Accept the Terms and Conditions and acknowledge the Privacy Policy to continue." };
  }
  return null;
}

export function PasswordInput({ show, onToggle, toggleLabel, ...props }: React.ComponentProps<typeof Input> & { show: boolean; onToggle?: () => void; toggleLabel?: string }) {
  return (
    <div className="relative">
      <Input {...props} type={show ? "text" : "password"} className={onToggle ? "pr-12" : undefined} />
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          aria-label={`${show ? "Hide" : "Show"} ${toggleLabel || "password"}`}
          aria-pressed={show}
          data-testid="button-toggle-password"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}

/** A new password and its confirmation, with the rules shown up front. */
export function NewPasswordFields({ label = "Create a password", password, confirmPassword, onPasswordChange, onConfirmChange }: {
  label?: string; password: string; confirmPassword: string; onPasswordChange: (value: string) => void; onConfirmChange: (value: string) => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <>
      <div className="sal-auth-field grid gap-2">
        <Label htmlFor="password">{label}</Label>
        <PasswordInput id="password" autoComplete="new-password" required value={password} onChange={(event) => onPasswordChange(event.target.value)} aria-describedby="password-hint" data-testid="input-password"
          show={show} onToggle={() => setShow(!show)} toggleLabel="passwords" />
        <p id="password-hint" className="sal-auth-hint text-sm text-muted-foreground">At least 12 characters, with one special character such as ! or ?.</p>
      </div>
      <div className="sal-auth-field grid gap-2">
        <Label htmlFor="confirmPassword">Confirm password</Label>
        <PasswordInput id="confirmPassword" autoComplete="new-password" required value={confirmPassword} onChange={(event) => onConfirmChange(event.target.value)} data-testid="input-confirm-password" show={show} />
      </div>
    </>
  );
}

/** Name, email and password fields shared by every sign-up form. Invitations already fix the email. */
export function SignupFields({ values, onChange, showEmail = true }: { values: SignupValues; onChange: (values: SignupValues) => void; showEmail?: boolean }) {
  const set = (field: keyof SignupValues) => (event: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...values, [field]: event.target.value });
  return (
    <>
      <div className="sal-auth-row grid grid-cols-2 gap-3">
        <div className="sal-auth-field grid gap-2">
          <Label htmlFor="firstName">First name</Label>
          <Input id="firstName" autoComplete="given-name" required value={values.firstName} onChange={set("firstName")} data-testid="input-first-name" />
        </div>
        <div className="sal-auth-field grid gap-2">
          <Label htmlFor="lastName">Last name</Label>
          <Input id="lastName" autoComplete="family-name" required value={values.lastName} onChange={set("lastName")} data-testid="input-last-name" />
        </div>
      </div>
      {showEmail && (
        <div className="sal-auth-field grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required value={values.email} onChange={set("email")} data-testid="input-email" />
        </div>
      )}
      <NewPasswordFields password={values.password} confirmPassword={values.confirmPassword}
        onPasswordChange={(password) => onChange({ ...values, password })} onConfirmChange={(confirmPassword) => onChange({ ...values, confirmPassword })} />
    </>
  );
}

export function SubmitButton({ pending, pendingLabel, children, ...props }: React.ComponentProps<typeof Button> & { pending: boolean; pendingLabel: string; children: ReactNode }) {
  return (
    <Button size="lg" type="submit" {...props} className="sal-button w-full" disabled={pending || props.disabled}>
      {pending ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {pendingLabel}</> : <>{children} <ArrowRight aria-hidden="true" /></>}
    </Button>
  );
}

/** Six-digit code for steps that the visitor submits with a button. */
export function CodeInput({ value, onChange, disabled, testId }: { value: string; onChange: (value: string) => void; disabled?: boolean; testId: string }) {
  return (
    <InputOTP maxLength={6} value={value} onChange={onChange} disabled={disabled} autoFocus autoComplete="one-time-code" aria-label="Six-digit code" data-testid={testId}>
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((index) => <InputOTPSlot key={index} index={index} className="sal-auth-slot" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}

export function PhoneField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="sal-auth-field">
      <Label htmlFor="phone">US mobile number</Label>
      <Input id="phone" type="tel" autoComplete="tel-national" placeholder="555-123-4567" value={formatPhone(value)}
        onChange={(event) => onChange(formatPhone(event.target.value))} required data-testid="input-phone" />
    </div>
  );
}

/**
 * Six-digit email code. Submits by itself once complete. Give it a new `key`
 * after a wrong code to clear it and return focus to the first box.
 */
export function EmailCodeEntry({ onComplete, pending, onResend, resending, testIdPrefix, resendTestId }: {
  onComplete: (code: string) => void; pending: boolean; onResend: () => void; resending: boolean; testIdPrefix: string; resendTestId: string;
}) {
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const change = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const next = [...digits];
    next[index] = value.slice(-1);
    setDigits(next);
    if (value && index < 5) boxes.current[index + 1]?.focus();
    if (next.every(Boolean)) onComplete(next.join(""));
  };
  const back = (index: number, event: KeyboardEvent) => {
    if (event.key === "Backspace" && !digits[index] && index > 0) boxes.current[index - 1]?.focus();
  };
  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    const code = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) return;
    setDigits(code.split(""));
    onComplete(code);
  };

  return (
    <div className="sal-auth-form grid gap-4">
      <div className="sal-auth-code flex justify-center gap-2" role="group" aria-label="Six-digit code" onPaste={paste}>
        {digits.map((digit, index) => (
          <Input key={index} ref={(element) => { boxes.current[index] = element; }} autoFocus={index === 0} inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"} maxLength={1} value={digit} disabled={pending} aria-label={`Digit ${index + 1}`}
            className="text-center" onChange={(event) => change(index, event.target.value)} onKeyDown={(event) => back(index, event)}
            data-testid={`${testIdPrefix}-${index}`} />
        ))}
      </div>
      <p className="sal-auth-hint text-sm text-muted-foreground" role="status">{pending ? "Checking your code…" : "The code expires in 10 minutes."}</p>
      <p className="sal-auth-hint text-sm text-muted-foreground">
        Didn't get it?{" "}
        <button type="button" className="sal-auth-inline font-medium underline underline-offset-4" onClick={onResend} disabled={resending} data-testid={resendTestId}>
          {resending ? "Sending…" : "Send a new code"}
        </button>
      </p>
    </div>
  );
}
