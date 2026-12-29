import {
  ArrowRight, Bell, Check, ClipboardList, FileCheck, Heart, Landmark, LockKeyhole,
  Mail, Shield, ShieldCheck, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SalFaqList } from "@/components/sal-faq-list";
import { trackAnalyticsEvent } from "@/lib/analytics";
import "@/pages/concierge.css";
import "@/pages/landing.css";

const support = [
  { icon: Bell, title: "Accounts & notices", items: ["Find open accounts", "Contact service providers", "Track each task to its next step"] },
  { icon: ShieldCheck, title: "Credit & identity", items: ["Help protect your loved one's credit", "Keep personal details private"] },
  { icon: Landmark, title: "Benefits & agencies", items: ["Organize government notices", "Keep track of insurance and benefits"] },
];

const steps = [
  ["01", "Create your account", "Enter your details and confirm your email address."],
  ["02", "Confirm it's you", "Add your phone number and verify your identity to keep the case secure."],
  ["03", "Give us permission", "Sign a limited power of attorney so we can act for your family."],
  ["04", "We take on the tasks", "Our care team begins the work, and you can follow each step from your dashboard."],
];

const faqs = [
  ["Which option should I choose?", "If someone has died, create a family account. If you are planning for yourself, create a HeartPlan. If neither feels right, call us and we'll talk it through."],
  ["What does it cost?", "A HeartPlan is free to begin. For support after a loss, our team will talk through the service plans with you, and you'll see the price before you pay."],
  ["How do you keep personal details private?", "An approved partner enters the certificate details, and the portal creates a Blockchain ID: a secure record number used in place of personal details. Our care team uses that number to find the case, so names and Social Security numbers stay protected."],
  ["Why do you need to verify my identity?", "We handle sensitive accounts and documents. Verifying who you are helps make sure only the right people can act for your loved one."],
  ["Who can see my HeartPlan?", "Your plan is private unless you choose to share it."],
  ["What if my loved one already had a HeartPlan?", "Let us know through the Report a loss link at the bottom of this page, or call us."],
  ["Do you work in my state?", "We support families nationwide, with a local team in Naples, Florida."],
] as const;

const heartPlan = [
  { icon: FileCheck, title: "Your wishes, documented", text: "Write down funeral preferences and other instructions in one secure place." },
  { icon: Mail, title: "Legacy messages", text: "Leave written, audio or video messages for the people you choose." },
  { icon: Users, title: "Trusted contacts", text: "Choose who is notified and who we contact first." },
  { icon: Heart, title: "A clear handoff", text: "Your plan gives your chosen people a clear place to begin." },
];

export default function Landing() {
  return (
    <main className="sal-concierge sal-home">
      <section className="sal-hero">
        <div className="sal-hero-copy">
          <p className="sal-eyebrow sal-home-label">Practical care, when it matters</p>
          <h1>Support for the tasks <em>that follow a loss.</em></h1>
          <p className="sal-hero-lede">We help families handle important accounts, notices and documents after someone dies. You can also make a HeartPlan now, so the people you love have clear guidance later.</p>
          <div className="sal-hero-actions">
            <Button asChild size="lg" className="sal-button" data-testid="button-sign-in-hero">
              <a href="/register" onClick={() => trackAnalyticsEvent("landing_cta_click", { cta: "register", placement: "hero" })}>Create a family account <ArrowRight aria-hidden="true" /></a>
            </Button>
            <a href="/demo" className="sal-home-demo" data-testid="button-demo-hero" onClick={() => trackAnalyticsEvent("landing_cta_click", { cta: "demo", placement: "hero" })}>Explore the demo</a>
          </div>
          <p className="sal-home-paths">
            Planning ahead? <a href="/heartplan-register" onClick={() => trackAnalyticsEvent("landing_cta_click", { cta: "heartplan", placement: "hero" })}>Start a free HeartPlan</a><br />
            Already have an account? <a href="/login" data-testid="link-family-sign-in" onClick={() => trackAnalyticsEvent("landing_cta_click", { cta: "login", placement: "hero" })}>Sign in here</a>
          </p>
        </div>
        <div className="sal-hero-image" role="img" aria-label="A loved one gently holding a family member's hand" />
      </section>

      <section className="sal-trust" aria-label="Security and privacy">
        <div><img src="/soc2-badge.png" alt="SOC 2 Compliant — Advantage Partners" /> SOC 2 Compliant</div><span className="sal-trust-dot" />
        <div><LockKeyhole aria-hidden="true" /> 256-bit encryption</div><span className="sal-trust-dot" />
        <div><Shield aria-hidden="true" /> Personal information protected</div>
      </section>

      <section className="sal-section sal-services">
        <header className="sal-section-heading"><h2>What we <em>help with</em></h2><p>Practical support for your family after a loss.</p></header>
        <div className="sal-service-grid">
          {support.map(({ icon: Icon, title, items }) => <article className="sal-service-card" key={title}>
            <div className="sal-service-icon"><Icon aria-hidden="true" /></div><h3>{title}</h3>
            <ul>{items.map(item => <li key={item}><Check aria-hidden="true" />{item}</li>)}</ul>
          </article>)}
        </div>
      </section>

      <section className="sal-section sal-steps">
        <header className="sal-section-heading"><h2>How it <em>works</em></h2><p>What happens when you open a family account.</p></header>
        <div className="sal-step-list">
          {steps.map(([n, title, text]) => <article className="sal-step" key={n}><span>{n}</span><div><h3>{title}</h3><p>{text}</p></div></article>)}
        </div>
      </section>

      <section className="sal-journey" aria-labelledby="after-death-support-heading">
        <header><h2 id="after-death-support-heading">Help before,<br />during and <em>after.</em></h2></header>
        <div className="sal-journey-line">
          <a href="/heartplan-register" className="sal-journey-card"><span>PLAN AHEAD</span><h3>HeartPlan</h3><p>Record your wishes and share guidance with the people you trust.</p><b>Explore HeartPlan <ArrowRight aria-hidden="true" /></b></a>
          <a href="/end-of-life-concierge" className="sal-journey-card" data-testid="button-end-of-life-concierge"><span>THE FINAL WEEKS</span><h3>End-of-Life Concierge</h3><p>We coordinate practical details alongside the care team, so you can be present.</p><b>Meet the concierge <ArrowRight aria-hidden="true" /></b></a>
          <a href="/get-started" className="sal-journey-card"><span>AFTER A LOSS</span><h3>Family support</h3><p>Help with notifications, accounts and the many steps that follow.</p><b>See where to begin <ArrowRight aria-hidden="true" /></b></a>
        </div>
      </section>

      <section className="sal-section sal-home-plan" id="heartplan">
        <div className="sal-copy">
          <h2>Plan ahead with <em>HeartPlan</em></h2>
          <p>Put your wishes, important documents and messages in one secure place. Choose the people who should be contacted, and they will have clear information when they need it.</p>
          <div className="sal-hero-actions">
            <Button asChild size="lg" className="sal-button" data-testid="button-heartplan-register"><a href="/heartplan-register">Start a free HeartPlan</a></Button>
            <a href="/login" className="sal-home-demo" data-testid="button-heartplan-signin">Sign in to your plan</a>
          </div>
        </div>
        <div className="sal-home-plan-grid">
          {heartPlan.map(({ icon: Icon, title, text }) => <article className="sal-service-card" key={title}>
            <div className="sal-service-icon"><Icon aria-hidden="true" /></div><h3>{title}</h3><p>{text}</p>
          </article>)}
        </div>
      </section>

      <section className="sal-section sal-faq">
        <div className="sal-faq-intro"><h2>Questions families<br /><em>often ask</em></h2><p>If you don't see your question here, we're happy to talk.</p><a href="tel:8885572083" className="sal-text-link">888-557-2083 <ArrowRight aria-hidden="true" /></a></div>
        <SalFaqList faqs={faqs} />
      </section>

      <aside className="sal-disclaimer"><ClipboardList aria-hidden="true" /><p>Steps After Life coordinates logistics and support. We do not provide medical care or legal advice. Account information is handled only through authorized channels.</p></aside>
    </main>
  );
}
