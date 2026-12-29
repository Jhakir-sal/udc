import { useState } from "react";
import { ChevronDown } from "lucide-react";

/** Accordion shared by the public pages. Styles live in pages/concierge.css. */
export function SalFaqList({ faqs }: { faqs: ReadonlyArray<readonly [question: string, answer: string]> }) {
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  return (
    <div className="sal-faq-list">{faqs.map(([question, answer], index) => <div className="sal-faq-item" key={question}>
      <button type="button" aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? null : index)}><span>{question}</span><ChevronDown aria-hidden="true" /></button>
      {openFaq === index && <p>{answer}</p>}
    </div>)}</div>
  );
}
