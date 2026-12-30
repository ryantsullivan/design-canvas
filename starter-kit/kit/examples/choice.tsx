import {
  Checkbox,
  Field,
  FieldLabel,
  RadioGroup,
  RadioGroupItem,
  Row,
  Slider,
  Stack,
  Switch,
  Text,
} from '@kit';

export default function Example() {
  return (
    <Stack gap={5} style={{ maxWidth: 480 }}>
      <Row gap={4}>
        <Checkbox aria-label="On" defaultChecked />
        <Checkbox aria-label="Partly on" defaultChecked="indeterminate" />
        <Checkbox aria-label="Off" />
        <Checkbox aria-label="Not available" disabled />
        <Switch aria-label="On" defaultChecked />
        <Switch aria-label="Off" />
      </Row>
      <Field>
        <FieldLabel>Who approves</FieldLabel>
        <RadioGroup defaultValue="lead">
          <RadioGroupItem value="lead">My team lead</RadioGroupItem>
          <RadioGroupItem value="finance">Finance</RadioGroupItem>
        </RadioGroup>
      </Field>
      <RadioGroup defaultValue="standard" aria-label="Delivery" orientation="horizontal">
        <RadioGroupItem card value="standard">
          <Text weight="medium">Standard</Text>
          <Text size="sm" tone="muted">
            5 days, no charge
          </Text>
        </RadioGroupItem>
        <RadioGroupItem card value="express">
          <Text weight="medium">Express</Text>
          <Text size="sm" tone="muted">
            Tomorrow, $12
          </Text>
        </RadioGroupItem>
      </RadioGroup>
      <Slider label="Limit" defaultValue={[40]} />
      <Slider label="Price" defaultValue={[20, 70]} />
    </Stack>
  );
}
