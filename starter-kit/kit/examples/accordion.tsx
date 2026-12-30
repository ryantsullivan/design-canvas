import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Stack,
  Text,
} from '@kit';

export default function Example() {
  return (
    <Stack gap={5} style={{ maxWidth: 520 }}>
      <Accordion type="single" collapsible defaultValue="who">
        <AccordionItem value="who">
          <AccordionTrigger>Who approves a request?</AccordionTrigger>
          <AccordionContent>Your team lead. Over $5,000, finance does too.</AccordionContent>
        </AccordionItem>
        <AccordionItem value="when">
          <AccordionTrigger>When will I hear back?</AccordionTrigger>
          <AccordionContent>Most requests are decided within two days.</AccordionContent>
        </AccordionItem>
      </Accordion>
      <Collapsible defaultOpen>
        <CollapsibleTrigger asChild>
          <Button variant="link">Show the history</Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Text tone="muted">Sent on 11 May. Seen on 12 May.</Text>
        </CollapsibleContent>
      </Collapsible>
    </Stack>
  );
}
