// What the canvas puts on an artboard when a person inserts a component by hand: a small, whole example
// with plain words to type over. `catalog.mjs` copies the code of each into the catalog, so it can use
// only what `@kit` exports. Every component that stands on its own has one; `test/kit.test.ts` holds
// the list to that.
import type { ReactElement } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  AlertTitle,
  Annotation,
  AspectRatio,
  Avatar,
  Badge,
  BarChart,
  Block,
  Brand,
  Breadcrumb,
  BreadcrumbItem,
  Button,
  ButtonGroup,
  Calendar,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Code,
  CodeInput,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Combobox,
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Container,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DatePicker,
  DescriptionItem,
  DescriptionList,
  DescriptionTerm,
  DescriptionValue,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dropzone,
  EmptyState,
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Grid,
  Heading,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Icon,
  IconButton,
  Input,
  InputGroup,
  InputGroupAddon,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Kbd,
  Label,
  LineChart,
  Link,
  Nav,
  NavItem,
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  Pagination,
  Placeholder,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress,
  Prose,
  RadioGroup,
  RadioGroupItem,
  Row,
  ScrollArea,
  SegmentedBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  Skeleton,
  Slider,
  Sparkline,
  Spinner,
  Stack,
  Stat,
  Step,
  Stepper,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
  TextLines,
  Textarea,
  Toast,
  Toggle,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TopBar,
} from '@kit';

interface Insert {
  code: ReactElement;
  /** What it is for, for people, where its description tells whoever writes code how to use it. */
  says?: string;
  /** How wide it is where nothing else says so, in pixels, or `full` for all of the artboard. */
  width?: number | 'full';
  /** Shows over the page, out of its own place, so its picture is taken by itself. */
  over?: true;
}

export const inserts: Record<string, Insert | false> = {
  Icon: {
    says: "One of the kit's icons, in the color of the text around it.",
    code: <Icon name="star" size="lg" />,
  },

  Button: { code: <Button>Button</Button> },
  IconButton: {
    says: 'A square button with an icon and no words.',
    code: <IconButton icon="plus" label="Add" variant="secondary" />,
  },
  ButtonGroup: {
    code: (
      <ButtonGroup>
        <Button variant="secondary">Left</Button>
        <Button variant="secondary">Middle</Button>
        <Button variant="secondary">Right</Button>
      </ButtonGroup>
    ),
  },
  Toggle: {
    code: (
      <Toggle aria-label="Bold" defaultPressed>
        <Icon name="bold" />
      </Toggle>
    ),
  },
  ToggleGroup: {
    says: 'A row of choices that stay pressed, one or several at a time.',
    code: (
      <ToggleGroup type="single" defaultValue="list" aria-label="View">
        <ToggleGroupItem value="list">List</ToggleGroupItem>
        <ToggleGroupItem value="board">Board</ToggleGroupItem>
      </ToggleGroup>
    ),
  },

  Heading: { says: 'A title.', code: <Heading>Heading</Heading> },
  Text: { says: 'A line or a paragraph of text.', code: <Text>A line of text</Text> },
  Link: { code: <Link href="#">Link</Link> },
  Code: { code: <Code>code</Code> },
  Kbd: { code: <Kbd>Esc</Kbd> },
  Prose: {
    says: 'Longer text to read, with its own headings, lists and quotes.',
    code: (
      <Prose>
        <h2>A longer read</h2>
        <p>Paragraphs, lists and quotes in here are styled as text to read.</p>
        <ul>
          <li>First point</li>
          <li>Second point</li>
        </ul>
      </Prose>
    ),
    width: 480,
  },

  Input: { says: 'One line to type in.', code: <Input placeholder="Name" />, width: 280 },
  Field: {
    says: 'One thing to fill in, with its label, help and error.',
    code: (
      <Field>
        <FieldLabel>Name</FieldLabel>
        <Input placeholder="First and last name" />
        <FieldDescription>As it is written on the invoice.</FieldDescription>
      </Field>
    ),
    width: 320,
  },
  InputGroup: {
    says: 'A field with an icon, a unit or a button inside its edge.',
    code: (
      <InputGroup>
        <InputGroupAddon>
          <Icon name="search" />
        </InputGroupAddon>
        <Input aria-label="Search" placeholder="Search" />
      </InputGroup>
    ),
    width: 320,
  },
  Textarea: {
    says: 'Several lines to type in.',
    code: <Textarea placeholder="Message" />,
    width: 320,
  },
  Label: { says: 'A label on its own, for something without one.', code: <Label>Label</Label> },
  Select: {
    says: 'Picks one of a few known choices.',
    code: (
      <Select defaultValue="one">
        <SelectTrigger aria-label="Choice">
          <SelectValue placeholder="Choose one" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">First choice</SelectItem>
          <SelectItem value="two">Second choice</SelectItem>
          <SelectItem value="three">Third choice</SelectItem>
        </SelectContent>
      </Select>
    ),
    width: 240,
  },
  Combobox: {
    code: (
      <Combobox
        aria-label="Choice"
        options={[
          { value: 'one', label: 'First choice' },
          { value: 'two', label: 'Second choice' },
          { value: 'three', label: 'Third choice' },
        ]}
        defaultValue="one"
      />
    ),
    width: 240,
  },
  DatePicker: {
    code: <DatePicker aria-label="Date" defaultValue={new Date(2030, 4, 14)} />,
    width: 220,
  },
  Calendar: {
    says: 'A month to pick a day from, or a first and last day.',
    code: (
      <Calendar
        mode="single"
        defaultMonth={new Date(2030, 4, 1)}
        selected={new Date(2030, 4, 14)}
      />
    ),
  },
  Checkbox: { code: <Checkbox aria-label="Choice" defaultChecked /> },
  RadioGroup: {
    code: (
      <RadioGroup defaultValue="one" aria-label="Choice">
        <RadioGroupItem value="one">First choice</RadioGroupItem>
        <RadioGroupItem value="two">Second choice</RadioGroupItem>
      </RadioGroup>
    ),
  },
  Switch: { code: <Switch aria-label="Setting" defaultChecked /> },
  Slider: { code: <Slider label="Amount" defaultValue={[40]} />, width: 280 },
  CodeInput: { code: <CodeInput defaultValue="4071" /> },
  Dropzone: { code: <Dropzone hint="PDF or PNG, up to 10 MB" />, width: 400 },
  Command: {
    code: (
      <Command>
        <CommandInput placeholder="Type a command or search" />
        <CommandList>
          <CommandGroup heading="Actions">
            <CommandItem icon="file-plus">New file</CommandItem>
            <CommandItem icon="settings">Settings</CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    ),
    width: 420,
  },

  Stack: {
    says: 'Things under each other with even space between them.',
    code: (
      <Stack>
        <Placeholder height="3rem" label="One" />
        <Placeholder height="3rem" label="Two" />
        <Placeholder height="3rem" label="Three" />
      </Stack>
    ),
    width: 280,
  },
  Row: {
    says: 'Things side by side with even space between them.',
    code: (
      <Row>
        <Placeholder height="4rem" label="One" />
        <Placeholder height="4rem" label="Two" />
        <Placeholder height="4rem" label="Three" />
      </Row>
    ),
    width: 420,
  },
  Grid: {
    says: 'Things in columns of the same width.',
    code: (
      <Grid columns={2}>
        <Placeholder height="4rem" label="One" />
        <Placeholder height="4rem" label="Two" />
        <Placeholder height="4rem" label="Three" />
        <Placeholder height="4rem" label="Four" />
      </Grid>
    ),
    width: 420,
  },
  Container: {
    code: (
      <Container>
        <Placeholder height="8rem" label="Content" />
      </Container>
    ),
    width: 'full',
  },
  Separator: { code: <Separator />, width: 280 },
  AspectRatio: {
    says: 'Keeps what it holds in a fixed shape at any width.',
    code: (
      <AspectRatio ratio={16 / 9}>
        <Placeholder height="100%" label="16 by 9" />
      </AspectRatio>
    ),
    width: 320,
  },
  ScrollArea: {
    says: 'Scrolls what it holds inside a fixed height.',
    code: (
      <ScrollArea style={{ height: 160 }}>
        <Stack>
          <Placeholder height="6rem" label="One" />
          <Placeholder height="6rem" label="Two" />
        </Stack>
      </ScrollArea>
    ),
    width: 280,
  },

  Card: {
    code: (
      <Card>
        <CardHeader>
          <CardTitle>Card title</CardTitle>
          <CardDescription>What this card is about</CardDescription>
        </CardHeader>
        <CardContent>
          <Text>What it says.</Text>
        </CardContent>
        <CardFooter>
          <Button size="sm">Open</Button>
        </CardFooter>
      </Card>
    ),
    width: 320,
  },
  Badge: {
    says: 'A word or number that marks a state, a type or a count.',
    code: <Badge tone="accent">New</Badge>,
  },
  Avatar: { code: <Avatar name="Amara Diallo" /> },
  Alert: {
    code: (
      <Alert>
        <AlertTitle>Something to know</AlertTitle>
        <AlertDescription>What it means, and what to do about it.</AlertDescription>
      </Alert>
    ),
    width: 400,
  },
  EmptyState: {
    says: 'What a list or screen says while there is nothing in it.',
    code: (
      <EmptyState>
        <EmptyStateIcon name="inbox" />
        <EmptyStateTitle>Nothing here yet</EmptyStateTitle>
        <EmptyStateDescription>What you add shows up here.</EmptyStateDescription>
        <EmptyStateActions>
          <Button>Add the first one</Button>
        </EmptyStateActions>
      </EmptyState>
    ),
    width: 400,
  },
  Progress: { code: <Progress value={62} label="Progress" />, width: 280 },
  Spinner: { code: <Spinner /> },
  Skeleton: {
    says: 'Holds the place of content while it loads.',
    code: <Skeleton shape="block" height="5rem" />,
    width: 280,
  },
  Stat: {
    code: <Stat label="This month" value="1,240" delta="8% more" trend="up" tone="success" />,
  },
  Item: {
    says: 'One row in a list, with a picture, words and buttons.',
    code: (
      <Item>
        <ItemMedia>
          <Icon name="file-text" size="lg" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Title of the item</ItemTitle>
          <ItemDescription>What it is</ItemDescription>
        </ItemContent>
        <ItemActions>
          <IconButton icon="ellipsis" label="More" size="sm" />
        </ItemActions>
      </Item>
    ),
    width: 400,
  },
  DescriptionList: {
    code: (
      <DescriptionList>
        <DescriptionItem>
          <DescriptionTerm>Status</DescriptionTerm>
          <DescriptionValue>Open</DescriptionValue>
        </DescriptionItem>
        <DescriptionItem>
          <DescriptionTerm>Owner</DescriptionTerm>
          <DescriptionValue>Amara Diallo</DescriptionValue>
        </DescriptionItem>
      </DescriptionList>
    ),
    width: 360,
  },
  Table: {
    code: (
      <Table label="Table">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>State</TableHead>
            <TableHead numeric>Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>First row</TableCell>
            <TableCell>Open</TableCell>
            <TableCell numeric>120</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Second row</TableCell>
            <TableCell>Done</TableCell>
            <TableCell numeric>80</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    ),
    width: 480,
  },

  BarChart: {
    code: (
      <BarChart
        label="Amount by month"
        data={[
          { month: 'Jan', amount: 31 },
          { month: 'Feb', amount: 28 },
          { month: 'Mar', amount: 44 },
          { month: 'Apr', amount: 39 },
        ]}
        x="month"
        series={[{ key: 'amount', label: 'Amount' }]}
      />
    ),
    width: 420,
  },
  LineChart: {
    code: (
      <LineChart
        label="Amount by week"
        data={[
          { week: 'W1', amount: 12 },
          { week: 'W2', amount: 18 },
          { week: 'W3', amount: 16 },
          { week: 'W4', amount: 27 },
        ]}
        x="week"
        series={[{ key: 'amount', label: 'Amount' }]}
      />
    ),
    width: 420,
  },
  SegmentedBar: {
    code: (
      <SegmentedBar
        label="Share by type"
        parts={[
          { label: 'First', value: 50 },
          { label: 'Second', value: 30 },
          { label: 'Third', value: 20 },
        ]}
      />
    ),
    width: 400,
  },
  Sparkline: {
    code: <Sparkline label="Eight weeks, rising" values={[12, 15, 14, 18, 21, 19, 26, 30]} />,
  },

  Tabs: {
    code: (
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">First</TabsTrigger>
          <TabsTrigger value="two">Second</TabsTrigger>
          <TabsTrigger value="three">Third</TabsTrigger>
        </TabsList>
        <TabsContent value="one">
          <Text tone="muted">What is under the first tab.</Text>
        </TabsContent>
        <TabsContent value="two">
          <Text tone="muted">What is under the second tab.</Text>
        </TabsContent>
        <TabsContent value="three">
          <Text tone="muted">What is under the third tab.</Text>
        </TabsContent>
      </Tabs>
    ),
    width: 400,
  },
  Breadcrumb: {
    says: 'The way to this page, with a link for each step.',
    code: (
      <Breadcrumb>
        <BreadcrumbItem href="#">Home</BreadcrumbItem>
        <BreadcrumbItem href="#">Section</BreadcrumbItem>
        <BreadcrumbItem>This page</BreadcrumbItem>
      </Breadcrumb>
    ),
  },
  Pagination: { code: <Pagination page={2} pages={8} /> },
  Nav: {
    says: "The product's links, down the side or across the top.",
    code: (
      <Nav>
        <NavItem icon="house" active>
          Home
        </NavItem>
        <NavItem icon="inbox">Inbox</NavItem>
        <NavItem icon="settings">Settings</NavItem>
      </Nav>
    ),
    width: 220,
  },
  NavigationMenu: {
    code: (
      <NavigationMenu>
        <NavigationMenuItem>
          <NavigationMenuLink href="#">Product</NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink href="#">Pricing</NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink href="#">Help</NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenu>
    ),
  },
  Stepper: {
    code: (
      <Stepper>
        <Step state="done">Details</Step>
        <Step state="current">Payment</Step>
        <Step>Review</Step>
      </Stepper>
    ),
    width: 420,
  },
  TopBar: {
    code: (
      <TopBar>
        <Brand>
          <Icon name="layers" size="lg" />
          Product
        </Brand>
        <Nav orientation="horizontal" style={{ flex: 1 }}>
          <NavItem active>Home</NavItem>
          <NavItem>Projects</NavItem>
        </Nav>
        <Button>Sign in</Button>
      </TopBar>
    ),
    width: 'full',
  },
  Brand: {
    says: "The product's name or logo.",
    code: (
      <Brand>
        <Icon name="layers" size="lg" />
        Product
      </Brand>
    ),
  },
  Sidebar: {
    says: 'The panel at the side of a product, with its links.',
    code: (
      <Sidebar>
        <SidebarHeader>
          <Brand>
            <Icon name="layers" size="lg" />
            Product
          </Brand>
        </SidebarHeader>
        <SidebarContent>
          <Nav>
            <NavItem icon="house" active>
              Home
            </NavItem>
            <NavItem icon="inbox">Inbox</NavItem>
            <NavItem icon="settings">Settings</NavItem>
          </Nav>
        </SidebarContent>
      </Sidebar>
    ),
  },

  Dialog: {
    says: 'A window over the page for one short task.',
    code: (
      <Dialog defaultOpen>
        <DialogTrigger asChild>
          <Button variant="secondary">Open the dialog</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Title of the dialog</DialogTitle>
            <DialogDescription>What it asks for, in a sentence.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ),
    over: true,
  },
  AlertDialog: {
    says: 'A question that must be answered, for something that cannot be undone.',
    code: (
      <AlertDialog defaultOpen>
        <AlertDialogTrigger asChild>
          <Button variant="danger">Delete</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <DialogHeader>
            <AlertDialogTitle>Delete this?</AlertDialogTitle>
            <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
          </DialogHeader>
          <DialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction>Delete</AlertDialogAction>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ),
    over: true,
  },
  Sheet: {
    says: 'A panel that slides in from an edge, for details beside the page.',
    code: (
      <Sheet defaultOpen>
        <DialogTrigger asChild>
          <Button variant="secondary">Open the sheet</Button>
        </DialogTrigger>
        <SheetContent>
          <DialogHeader>
            <DialogTitle>Title of the sheet</DialogTitle>
            <DialogDescription>Details beside the page.</DialogDescription>
          </DialogHeader>
        </SheetContent>
      </Sheet>
    ),
    over: true,
  },
  Popover: {
    says: 'A small panel with controls that opens beside a button.',
    code: (
      <Popover defaultOpen>
        <PopoverTrigger asChild>
          <Button variant="secondary">Filter</Button>
        </PopoverTrigger>
        <PopoverContent aria-label="Filter">
          <Field>
            <FieldLabel>At least</FieldLabel>
            <Input defaultValue="500" />
          </Field>
        </PopoverContent>
      </Popover>
    ),
    over: true,
  },
  HoverCard: {
    says: 'A preview that shows while the pointer rests on a link.',
    code: (
      <HoverCard defaultOpen>
        <HoverCardTrigger asChild>
          <Link>Amara Diallo</Link>
        </HoverCardTrigger>
        <HoverCardContent align="start">
          <Text weight="medium">Amara Diallo</Text>
          <Text size="sm" tone="muted">
            Team lead
          </Text>
        </HoverCardContent>
      </HoverCard>
    ),
    over: true,
  },
  Tooltip: {
    says: 'Says what a control does when the pointer rests on it.',
    code: (
      <Tooltip content="Copy the link" side="bottom" defaultOpen>
        <IconButton icon="link" label="Copy the link" variant="secondary" />
      </Tooltip>
    ),
    over: true,
  },
  DropdownMenu: {
    code: (
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary">Actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem icon="pencil">Edit</DropdownMenuItem>
          <DropdownMenuItem icon="copy">Duplicate</DropdownMenuItem>
          <DropdownMenuItem icon="trash-2" tone="danger">
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ),
    over: true,
  },
  ContextMenu: {
    code: (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Block label="Press here with the other mouse button" height="8rem" />
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem icon="copy">Copy</ContextMenuItem>
          <ContextMenuItem icon="trash-2" tone="danger">
            Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    ),
    width: 320,
  },
  Toast: {
    says: 'A short message that shows for a moment.',
    code: <Toast tone="success" title="Saved" description="Everyone can see it now." />,
    width: 360,
  },

  Accordion: {
    says: 'Sections that open and close under their titles.',
    code: (
      <Accordion type="single" collapsible defaultValue="one">
        <AccordionItem value="one">
          <AccordionTrigger>First question</AccordionTrigger>
          <AccordionContent>The answer to it.</AccordionContent>
        </AccordionItem>
        <AccordionItem value="two">
          <AccordionTrigger>Second question</AccordionTrigger>
          <AccordionContent>The answer to that one.</AccordionContent>
        </AccordionItem>
      </Accordion>
    ),
    width: 420,
  },
  Collapsible: {
    code: (
      <Collapsible defaultOpen>
        <CollapsibleTrigger asChild>
          <Button variant="link">Show more</Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Text tone="muted">What was hidden.</Text>
        </CollapsibleContent>
      </Collapsible>
    ),
    width: 320,
  },

  Placeholder: { code: <Placeholder height="10rem" label="Picture" />, width: 280 },
  TextLines: { code: <TextLines lines={4} />, width: 320 },
  Block: { code: <Block label="Not worked out yet" height="8rem" />, width: 320 },
  // The frame of a whole screen, which an artboard has around everything on it.
  Screen: false,

  Annotation: {
    code: <Annotation number={1}>How this works.</Annotation>,
    width: 280,
  },
};
