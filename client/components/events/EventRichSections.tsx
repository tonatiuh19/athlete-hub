import { useMemo } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { sanitizeHtml } from "@/utils/sanitizeHtml";
import { splitRichHtmlSections } from "@/utils/richHtmlSections";
import { cn } from "@/lib/utils";

/** Fewer titled sections than this: plain rich text reads better than panels. */
const MIN_SECTIONS = 2;

/**
 * Organizer rich text (convocatoria, reglamento) rendered as an intro plus collapsible
 * sections split at headings / bold "Label:" paragraphs, so long text is scannable.
 */
export default function EventRichSections({
  html,
  className,
}: {
  html: string;
  className?: string;
}) {
  const safe = useMemo(() => sanitizeHtml(html.trim()), [html]);
  const split = useMemo(() => splitRichHtmlSections(safe), [safe]);

  if (split.sections.length < MIN_SECTIONS) {
    return <div className={cn("blog-prose", className)} dangerouslySetInnerHTML={{ __html: safe }} />;
  }

  return (
    <div className={cn("space-y-4", className)}>
      {split.intro ? (
        <div className="blog-prose" dangerouslySetInnerHTML={{ __html: split.intro }} />
      ) : null}
      <Accordion
        type="multiple"
        defaultValue={["section-0"]}
        className="overflow-hidden rounded-2xl border border-border bg-card/50"
      >
        {split.sections.map((section, i) => (
          <AccordionItem
            key={`${section.title}-${i}`}
            value={`section-${i}`}
            className="border-border/70 px-4 last:border-b-0 md:px-5"
          >
            <AccordionTrigger className="py-4 text-left text-base font-semibold text-foreground hover:text-primary hover:no-underline">
              {section.title}
            </AccordionTrigger>
            <AccordionContent className="pb-5">
              <div className="blog-prose" dangerouslySetInnerHTML={{ __html: section.html }} />
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
}
