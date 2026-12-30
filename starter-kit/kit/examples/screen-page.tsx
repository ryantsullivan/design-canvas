import {
  Badge,
  Brand,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Container,
  Grid,
  Heading,
  Icon,
  Nav,
  NavItem,
  Placeholder,
  Row,
  Screen,
  Stack,
  Text,
  TopBar,
} from '@kit';

const reasons = [
  {
    icon: 'clock',
    title: 'Decided in two days',
    text: 'Each request goes straight to the right person.',
  },
  { icon: 'wallet', title: 'Budgets in view', text: 'Everyone sees what is left before they ask.' },
  {
    icon: 'message-square',
    title: 'Questions in one place',
    text: 'Answers stay with the request.',
  },
] as const;

export default function Landing() {
  return (
    <Screen background="surface">
      <TopBar>
        <Brand>
          <Icon name="layers" size="lg" />
          Fernhill
        </Brand>
        <Nav orientation="horizontal" style={{ flex: 1 }}>
          <NavItem>Product</NavItem>
          <NavItem>Pricing</NavItem>
        </Nav>
        <Button variant="ghost">Sign in</Button>
        <Button>Try it</Button>
      </TopBar>
      <Container>
        <Stack gap={7} paddingY={8}>
          <Grid columns={2} gap={7} align="center">
            <Stack gap={5} align="start">
              <Badge tone="accent">For small teams</Badge>
              <Heading level={1} size="display">
                Ask once, hear back this week
              </Heading>
              <Text size="lg" tone="muted">
                One place for every purchase, trip and tool your team asks for.
              </Text>
              <Row>
                <Button size="lg">Start with your team</Button>
                <Button size="lg" variant="ghost">
                  See an example
                  <Icon name="arrow-right" />
                </Button>
              </Row>
            </Stack>
            <Placeholder ratio={4 / 3} label="Product picture" />
          </Grid>
          <Grid minColumn="16rem" gap={5}>
            {reasons.map((r) => (
              <Card key={r.title} variant="quiet">
                <CardHeader>
                  <Icon name={r.icon} size="lg" style={{ marginBottom: 'var(--space-2)' }} />
                  <CardTitle>{r.title}</CardTitle>
                  <CardDescription>{r.text}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </Grid>
        </Stack>
      </Container>
    </Screen>
  );
}
