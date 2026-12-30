import {
  Brand,
  Heading,
  Icon,
  IconButton,
  Screen,
  Stack,
  TopBar,
  Card,
  CardContent,
  Row,
  Skeleton,
} from '@kit';

export default function Loading() {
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
        <Heading level={1} size="h3">
          Waiting for you
        </Heading>
        <Card>
          <CardContent>
            <Stack gap={5}>
              {[1, 2, 3].map((n) => (
                <Row key={n}>
                  <Skeleton shape="circle" />
                  <Stack gap={0} style={{ flex: 1 }}>
                    <Skeleton width="60%" />
                    <Skeleton width="30%" />
                  </Stack>
                </Row>
              ))}
            </Stack>
          </CardContent>
        </Card>
      </Stack>
    </Screen>
  );
}
