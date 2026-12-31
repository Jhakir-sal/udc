import { useState } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { AuthPage } from "@/components/auth-page";
import { SubmitButton } from "@/components/signup-form";
import { serverMessage } from "@/lib/auth-utils";
import { apiRequest } from "@/lib/queryClient";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";

export default function ReportLossPage() {
  const { toast } = useToast();
  const [plannerName, setPlannerName] = useState("");
  const [plannerEmail, setPlannerEmail] = useState("");
  const [requesterName, setRequesterName] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [requesterPhone, setRequesterPhone] = useState("");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/heartplan/activation-requests", {
        plannerName: plannerName.trim(),
        plannerEmail: plannerEmail.trim(),
        requesterName: requesterName.trim(),
        requesterEmail: requesterEmail.trim(),
        requesterPhone: requesterPhone.trim() || undefined,
        message: message.trim() || undefined,
      });
      return res.json();
    },
    onSuccess: () => setSubmitted(true),
    onError: (error: any) => {
      toast({
        title: "Could not submit report",
        description: serverMessage(error, "Please try again, or call us at 888-557-2083."),
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!plannerName.trim() || !plannerEmail.trim() || !requesterName.trim() || !requesterEmail.trim()) {
      toast({ title: "Please fill in all required fields", variant: "destructive" });
      return;
    }
    submitMutation.mutate();
  };

  const aside = {
    title: "What happens next",
    items: [
      "We email you a link to confirm the report",
      "Our care team reviews it",
      "Nothing in their plan changes until that review is done",
      <>Rather talk to someone? Call <a href="tel:8885572083">888-557-2083</a></>,
    ],
  };

  if (submitted) return (
    <AuthPage
      eyebrow="Report a loss"
      heading={<span data-testid="text-report-submitted">Please check <em>your email</em></span>}
      lede={<>If the details match a HeartPlan, we've sent a link to <strong>{requesterEmail.trim()}</strong>. Open it to confirm your report. It works for seven days.</>}
      aside={aside}
      links={<p>Something not right? <button type="button" className="sal-auth-inline" onClick={() => setSubmitted(false)} data-testid="button-edit-report">Check the details and send again</button></p>}
    >
      <div className="sal-auth-note">
        <p><strong>Don't see it?</strong> Check your spam folder first. The email only arrives if your address is the one listed for you in their plan.</p>
        <p className="mt-2">If you're not sure which address they used, call us at <a className="font-semibold underline underline-offset-4" href="tel:8885572083">888-557-2083</a> and we'll help.</p>
      </div>
    </AuthPage>
  );

  return (
    <AuthPage
      eyebrow="Report a loss"
      heading={<>Tell us about <em>a loss</em></>}
      lede="We're sorry for your loss. If they had a HeartPlan and named you as a trusted contact, let us know here."
      aside={aside}
      links={<p>No HeartPlan, or not sure? <Link href="/get-started" data-testid="link-report-get-started">Get help from our care team</Link></p>}
    >
      <form onSubmit={handleSubmit} className="sal-auth-form">
        <section className="sal-auth-group" aria-labelledby="report-planner">
          <h2 id="report-planner">The person who died</h2>
          <div className="sal-auth-field">
            <Label htmlFor="plannerName">Their full name</Label>
            <Input id="plannerName" value={plannerName} maxLength={200} required
              onChange={(e) => setPlannerName(e.target.value)} data-testid="input-planner-name" />
          </div>
          <div className="sal-auth-field">
            <Label htmlFor="plannerEmail">Their email</Label>
            <Input id="plannerEmail" type="email" value={plannerEmail} maxLength={255} required aria-describedby="plannerEmail-hint"
              onChange={(e) => setPlannerEmail(e.target.value)} data-testid="input-planner-email" />
            <p id="plannerEmail-hint" className="sal-auth-hint">The one they used for their HeartPlan.</p>
          </div>
        </section>

        <section className="sal-auth-group" aria-labelledby="report-requester">
          <h2 id="report-requester">About you</h2>
          <div className="sal-auth-field">
            <Label htmlFor="requesterName">Your full name</Label>
            <Input id="requesterName" autoComplete="name" value={requesterName} maxLength={200} required
              onChange={(e) => setRequesterName(e.target.value)} data-testid="input-requester-name" />
          </div>
          <div className="sal-auth-field">
            <Label htmlFor="requesterEmail">Your email</Label>
            <Input id="requesterEmail" type="email" autoComplete="email" value={requesterEmail} maxLength={255} required aria-describedby="requesterEmail-hint"
              onChange={(e) => setRequesterEmail(e.target.value)} data-testid="input-requester-email" />
            <p id="requesterEmail-hint" className="sal-auth-hint">Use the address they listed for you as a trusted contact.</p>
          </div>
          <div className="sal-auth-field">
            <Label htmlFor="requesterPhone">Your phone number (optional)</Label>
            <Input id="requesterPhone" type="tel" autoComplete="tel" value={requesterPhone} maxLength={50}
              onChange={(e) => setRequesterPhone(e.target.value)} data-testid="input-requester-phone" />
          </div>
          <div className="sal-auth-field">
            <Label htmlFor="message">Anything else we should know? (optional)</Label>
            <Textarea id="message" value={message} maxLength={2000} rows={3} aria-describedby="message-hint"
              onChange={(e) => setMessage(e.target.value)} data-testid="input-report-message" />
            <p id="message-hint" className="sal-auth-hint">For example, the date they died or the best time to reach you.</p>
          </div>
        </section>

        <SubmitButton pending={submitMutation.isPending} pendingLabel="Sending your report…" data-testid="button-submit-report">Send report</SubmitButton>
      </form>
    </AuthPage>
  );
}
