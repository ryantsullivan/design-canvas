import { useLayoutEffect, useRef, useState } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
  Calendar,
  CodeInput,
  Combobox,
  Command,
  CommandInput,
  DatePicker,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  Dropzone,
  Field,
  FieldError,
  FieldLabel,
  Input,
  InputGroup,
  LineChart,
  Pagination,
  Progress,
  RadioGroup,
  RadioGroupItem,
  Screen,
  ScrollArea,
  Slider,
  Stack,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
} from '@kit';

// Screens for the tests that no example shows: `?case=Controlled`.

function Owner(props: { value?: string; defaultValue?: string }) {
  return (
    <Combobox
      aria-label="Owner"
      options={[
        { value: 'jonas', label: 'Jonas' },
        { value: 'mei', label: 'Mei' },
      ]}
      value={props.value}
      defaultValue={props.defaultValue}
    />
  );
}

export function Controlled() {
  const [who, setWho] = useState<string | undefined>('jonas');
  const [day, setDay] = useState<Date | undefined>(new Date(2030, 4, 14));
  return (
    <Stack>
      <Combobox
        aria-label="Who"
        options={[
          { value: 'jonas', label: 'Jonas' },
          { value: 'mei', label: 'Mei' },
        ]}
        value={who}
        onValueChange={setWho}
      />
      <DatePicker aria-label="Day" value={day} onValueChange={setDay} />
      <Button
        onClick={() => {
          setWho(undefined);
          setDay(undefined);
        }}
      >
        Clear
      </Button>
      <Owner defaultValue="mei" />
    </Stack>
  );
}

export function Fields() {
  const [files, setFiles] = useState('');
  const [row, setRow] = useState(1);
  return (
    <Stack>
      <Field>
        <FieldLabel>Email</FieldLabel>
        <Input id="email" />
      </Field>
      <Field disabled>
        <FieldLabel>Who approves</FieldLabel>
        <RadioGroup defaultValue="lead">
          <RadioGroupItem value="lead">Team lead</RadioGroupItem>
        </RadioGroup>
      </Field>
      <Field invalid>
        <FieldLabel>Share</FieldLabel>
        <Slider defaultValue={[40]} />
        <FieldError>Pick 50 or more.</FieldError>
      </Field>
      <Field invalid>
        <FieldLabel>Sign-in code</FieldLabel>
        <CodeInput />
        <FieldError>Ask for a new code.</FieldError>
      </Field>
      <Field>
        <CodeInput defaultValue="123456" />
      </Field>
      <Field>
        <FieldLabel>Amount</FieldLabel>
        <InputGroup>
          <Input id={`amount-${row}`} />
          <Combobox id="unit" aria-label="Unit" options={[]} />
        </InputGroup>
      </Field>
      <Button onClick={() => setRow(2)}>Next row</Button>
      <Dropzone
        accept=".pdf,image/*"
        onFiles={(list) => setFiles(list.map((f) => f.name).join(', '))}
      />
      <output>{files}</output>
    </Stack>
  );
}

export function Sizes() {
  return (
    <Stack align="start">
      <Toggle size="sm">Small</Toggle>
      <Toggle size="lg">Large</Toggle>
      <InputGroup>
        <Input size="lg" aria-label="Large input" />
      </InputGroup>
      <InputGroup>
        <Input size="sm" aria-label="Small input" />
      </InputGroup>
      <Slider orientation="vertical" defaultValue={[40]} label="Level" />
      <ToggleGroup type="single" orientation="vertical" defaultValue="a">
        <ToggleGroupItem value="a">One</ToggleGroupItem>
        <ToggleGroupItem value="b">Two</ToggleGroupItem>
      </ToggleGroup>
      <Progress value={120} label="Budget used" />
    </Stack>
  );
}

/** A language switch, with parts in parts. */
export function Languages() {
  const [arabic, setArabic] = useState(true);
  const outside = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState('');
  useLayoutEffect(() => setFirst(outside.current ? 'there' : 'missing'), []);
  return (
    <Screen dir={arabic ? 'rtl' : 'ltr'}>
      <Button onClick={() => setArabic((was) => !was)}>Switch</Button>
      <output>{first}</output>
      <ScrollArea ref={outside}>
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">One</TabsTrigger>
            <TabsTrigger value="b">Two</TabsTrigger>
          </TabsList>
          <TabsContent value="a">
            <Pagination page={2} pages={4} />
            <Calendar />
          </TabsContent>
        </Tabs>
      </ScrollArea>
      <Dialog defaultOpen modal={false}>
        <DialogContent>
          <DialogTitle>Move it?</DialogTitle>
          <Slider defaultValue={[20]} label="Level" />
        </DialogContent>
      </Dialog>
    </Screen>
  );
}

export function Busy() {
  const [count, setCount] = useState(0);
  const add = () => setCount((n) => n + 1);
  return (
    <Stack>
      <Button loading onClick={add}>
        Save
      </Button>
      <Button asChild loading onClick={add}>
        <a href="#next" onClick={add}>
          Send
        </a>
      </Button>
      <Dialog>
        <Button asChild>
          <DialogTrigger asChild>
            <a href="#open">Open</a>
          </DialogTrigger>
        </Button>
      </Dialog>
      <output>{count}</output>
    </Stack>
  );
}

export function Padding() {
  const [p, setP] = useState<4 | 5>(4);
  return (
    <Stack>
      <Button onClick={() => setP(5)}>More</Button>
      <Stack data-testid="axis" padding={p} paddingX={6}>
        Axis
      </Stack>
      <Stack data-testid="style" padding={p} paddingX={6} style={{ padding: 10 }}>
        Style
      </Stack>
    </Stack>
  );
}

export function Outermost() {
  return (
    <Stack>
      <Command>
        <CommandInput data-dc-id="search" style={{ paddingLeft: 40 }} placeholder="Search" />
      </Command>
      <Accordion type="single" collapsible>
        <AccordionItem value="a">
          <AccordionTrigger data-dc-id="title" style={{ paddingLeft: 40 }}>
            Title
          </AccordionTrigger>
          <AccordionContent>Text</AccordionContent>
        </AccordionItem>
      </Accordion>
    </Stack>
  );
}

export function Gaps() {
  return (
    <LineChart
      label="Gaps"
      x="week"
      series={[{ key: 'n', label: 'Count' }]}
      data={[10, null, 25, null, 40, 42].map((n, i) => ({ week: `W${i + 1}`, n }))}
    />
  );
}
