import {
  Checkbox,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  InputGroup,
  InputGroupAddon,
  Label,
  Stack,
  Switch,
  Textarea,
} from '@kit';

export default function Example() {
  return (
    <FieldSet style={{ maxWidth: 420 }}>
      <FieldLegend>Request a purchase</FieldLegend>
      <Field>
        <FieldLabel>What do you need?</FieldLabel>
        <Input placeholder="A standing desk" />
        <FieldDescription>One request per item.</FieldDescription>
      </Field>
      <Field invalid>
        <FieldLabel>Cost</FieldLabel>
        <InputGroup>
          <InputGroupAddon>$</InputGroupAddon>
          <Input defaultValue="12,00O" />
        </InputGroup>
        <FieldError>Use digits only, such as 1200.</FieldError>
      </Field>
      <Field>
        <FieldLabel optional>Why now?</FieldLabel>
        <Textarea defaultValue="The old one no longer locks at standing height." />
      </Field>
      <Field orientation="horizontal">
        <Checkbox defaultChecked />
        <FieldContent>
          <FieldLabel>Needed within a week</FieldLabel>
          <FieldDescription>Moves it to the top of the queue.</FieldDescription>
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel>Tell me when it is decided</FieldLabel>
        </FieldContent>
        <Switch defaultChecked />
      </Field>
      <Stack gap={1}>
        <Label htmlFor="cost-centre">Cost centre</Label>
        <Input id="cost-centre" defaultValue="Workplace" disabled />
      </Stack>
    </FieldSet>
  );
}
