import {
  Avatar,
  Badge,
  Brand,
  Button,
  Card,
  Heading,
  Icon,
  IconButton,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Row,
  Screen,
  Stack,
  Text,
  TopBar,
} from '@kit';

const requests = [
  { title: 'New laptop for Sam', by: 'Jonas Berg', cost: '$1,840', days: 3 },
  { title: 'Conference in May', by: 'Mei Tanaka', cost: '$960', days: 1 },
  { title: 'Meeting room screen', by: 'Tunde Okafor', cost: '$2,210', days: 1 },
];

export const samples = {
  three: requests,
  farTooMany: [...requests, ...requests, ...requests, ...requests],
};

export default function InboxPhone({ sample = samples.three }) {
  return (
    <Screen>
      <TopBar>
        <Brand style={{ flex: 1 }}>
          <Icon name="layers" size="lg" />
          Fernhill
        </Brand>
        <IconButton icon="menu" label="Menu" size="lg" />
      </TopBar>
      <Stack gap={5} padding={4}>
        <Stack gap={0}>
          <Heading level={1} size="h3">
            Waiting for you
          </Heading>
          <Text tone="muted">{sample.length} requests, oldest first</Text>
        </Stack>
        <Card style={{ paddingBlock: 0, gap: 0, overflow: 'hidden' }}>
          <ItemGroup>
            {sample.map((r, i) => (
              <Item key={i} interactive>
                <ItemMedia>
                  <Avatar name={r.by} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{r.title}</ItemTitle>
                  <ItemDescription>{r.days === 1 ? '1 day' : `${r.days} days`}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Badge variant="outline">{r.cost}</Badge>
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
        </Card>
        <Row gap={2}>
          <Button size="lg" block>
            Review the oldest
          </Button>
        </Row>
      </Stack>
    </Screen>
  );
}
