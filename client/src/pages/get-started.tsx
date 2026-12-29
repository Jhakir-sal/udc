import { Link } from "wouter";
import { ArrowRight, HeartHandshake, MapPin, Phone, ShieldCheck, Sparkles } from "lucide-react";
import { usePageMetadata } from "@/hooks/use-page-metadata";
import "@/pages/concierge.css";
import "@/pages/get-started.css";

export default function GetStarted() {
  usePageMetadata(
    "Get Started | Steps After Life",
    "Get help with the accounts, notices and paperwork that follow a loss, or create a HeartPlan to record your own wishes.",
  );

  return (
    <main className="sal-concierge sal-start">
      <section className="sal-hero">
        <div className="sal-hero-copy">
          <p className="sal-eyebrow sal-start-label">Get started</p>
          <h1>You don't have to<br /><em>do this alone.</em></h1>
          <p className="sal-hero-lede">Tell us what brings you here, and we'll take it one step at a time.</p>
          <div className="sal-start-choices">
            <Link href="/register" className="sal-start-choice sal-start-primary" data-testid="link-start-family">
              <span className="sal-service-icon"><HeartHandshake aria-hidden="true" /></span>
              <span><strong>Create a family account</strong><small>Someone has died, and I need help with what comes next.</small></span>
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="/heartplan-register" className="sal-start-choice" data-testid="link-start-heartplan">
              <span className="sal-service-icon"><Sparkles aria-hidden="true" /></span>
              <span><strong>Create a HeartPlan</strong><small>I want to record my wishes and plan ahead.</small></span>
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <p className="sal-start-signin">Already have an account? <Link href="/login">Sign in</Link></p>
        </div>
        <div className="sal-hero-image" role="img" aria-label="A loved one gently holding a family member's hand" />
      </section>

      <section className="sal-trust" aria-label="Our service">
        <div><MapPin aria-hidden="true" /> Nationwide support, local Naples team</div><span className="sal-trust-dot" />
        <div><ShieldCheck aria-hidden="true" /> Your choices, your permission</div><span className="sal-trust-dot" />
        <div><Phone aria-hidden="true" /> <span>Not sure where to begin? Call <a href="tel:8885572083">888-557-2083</a></span></div>
      </section>
    </main>
  );
}
