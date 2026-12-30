import {
  Button,
  Field,
  FieldLabel,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Stack,
} from '@kit';

export default function Example() {
  return (
    <Popover defaultOpen>
      <PopoverTrigger asChild>
        <Button variant="secondary">Filter</Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Filter requests">
        <Stack>
          <Field>
            <FieldLabel>Costs at least</FieldLabel>
            <Input defaultValue="500" />
          </Field>
          <Button size="sm">Show 8 requests</Button>
        </Stack>
      </PopoverContent>
    </Popover>
  );
}
