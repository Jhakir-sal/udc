import type { ReactNode } from "react";
import { Check } from "lucide-react";
import "@/pages/concierge.css";
import "./auth-page.css";

interface AuthPageProps {
  eyebrow: string;
  heading: ReactNode;
  lede: ReactNode;
  /** Shown above the form as "where am I" progress. */
  steps?: readonly string[];
  currentStep?: number;
  stepTestIds?: readonly string[];
  /** Panel over the photo; on small screens it follows the form. */
  aside: { title: string; items: readonly ReactNode[] };
  /** Links under the form, such as "Already have an account?". */
  links?: ReactNode;
  children: ReactNode;
}

/** Shared layout for sign-in, sign-up and other single-form pages. */
export function AuthPage({ eyebrow, heading, lede, steps, currentStep = 0, stepTestIds, aside, links, children }: AuthPageProps) {
  return (
    <main className="sal-concierge sal-auth">
      <div className="sal-auth-main">
        <div className="sal-auth-body">
          {steps && (
            <ol className="sal-auth-steps" aria-label="Progress">
              {steps.map((step, index) => (
                <li key={step} data-testid={stepTestIds?.[index]} data-state={index < currentStep ? "done" : index === currentStep ? "current" : "next"} aria-current={index === currentStep ? "step" : undefined}>{step}</li>
              ))}
            </ol>
          )}
          <p className="sal-eyebrow">{eyebrow}</p>
          <h1>{heading}</h1>
          <p className="sal-auth-lede">{lede}</p>
          {children}
          {links && <div className="sal-auth-links">{links}</div>}
        </div>
      </div>
      <div className="sal-auth-photo">
        <div className="sal-auth-photo-inner">
          <aside className="sal-auth-aside">
            <h2>{aside.title}</h2>
            <ul>{aside.items.map((item, index) => <li key={index}><Check aria-hidden="true" /><span>{item}</span></li>)}</ul>
          </aside>
        </div>
      </div>
    </main>
  );
}
