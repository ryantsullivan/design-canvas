import {
  Avatar,
  Badge,
  Brand,
  Button,
  Card,
  CardContent,
  Heading,
  Icon,
  IconButton,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Row,
  Screen,
  Stack,
  Text,
  TopBar,
} from '@kit';

const requests = [
  { title: 'New laptop for Sam', by: 'Jonas Berg', type: 'Equipment', cost: '$1,840.00' },
  { title: 'Conference in May', by: 'Mei Tanaka', type: 'Travel', cost: '$960.50' },
  { title: 'Meeting room screen', by: 'Tunde Okafor', type: 'Equipment', cost: '$2,210.00' },
  { title: 'Design tool, ten seats', by: 'Amara Diallo', type: 'Software', cost: '$1,200.00' },
  { title: 'Train to the workshop', by: 'Jonas Berg', type: 'Travel', cost: '$184.00' },
  { title: 'Two standing desks', by: 'Mei Tanaka', type: 'Equipment', cost: '$1,370.00' },
];

export default function Requests() {
  return (
    <Screen>
      <TopBar>
        <Brand style={{ flex: 1 }}>
          <Icon name="layers" size="lg" />
          Fernhill
        </Brand>
        <IconButton icon="menu" label="Menu" size="lg" />
      </TopBar>
      <Stack gap={5} padding={6}>
        <Stack gap={0}>
          <Heading level={1} size="h2">
            Waiting for you
          </Heading>
          <Text tone="muted">Six requests, oldest first</Text>
        </Stack>
        <div
          style={{
            display: 'grid',
            gap: 'var(--space-4)',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          }}
        >
          {requests.map((r) => (
            <Card key={r.title}>
              <CardContent>
                <Stack gap={4}>
                  <Item style={{ padding: 0 }}>
                    <ItemMedia>
                      <Avatar name={r.by} />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{r.title}</ItemTitle>
                      <ItemDescription>{r.by}</ItemDescription>
                    </ItemContent>
                  </Item>
                  <Row justify="between">
                    <Badge>{r.type}</Badge>
                    <Text weight="semibold">{r.cost}</Text>
                  </Row>
                  <Button block>Review</Button>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </div>
      </Stack>
    </Screen>
  );
}
