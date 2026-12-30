import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  Grid,
  Heading,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Row,
  Screen,
  Stack,
  Text,
} from '@kit';

export default function OneRequest() {
  return (
    <Screen background="canvas">
      <Grid columns={2} gap={7} align="center" style={{ minHeight: '100vh', padding: 64 }}>
        <Stack gap={5}>
          <Heading level={1} size="h1">
            From asked to approved in two days
          </Heading>
          <Text size="lg" tone="muted">
            Fernhill sends each request straight to the person who decides.
          </Text>
        </Stack>
        <Card variant="raised">
          <CardContent>
            <Stack gap={5}>
              <Item style={{ padding: 0 }}>
                <ItemMedia>
                  <Avatar name="Jonas Berg" />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>New laptop for Sam</ItemTitle>
                  <ItemDescription>Jonas Berg, 3 days ago</ItemDescription>
                </ItemContent>
              </Item>
              <Row justify="between">
                <Badge>Equipment</Badge>
                <Text weight="semibold">$1,840.00</Text>
              </Row>
              <Button block>Approve</Button>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
    </Screen>
  );
}
