import { Progress, Row, Skeleton, Spinner, Stack, Text } from '@kit';

export default function Example() {
  return (
    <Stack gap={5} style={{ maxWidth: 420 }}>
      <Row>
        <Skeleton shape="circle" />
        <Stack gap={0} style={{ flex: 1 }}>
          <Skeleton width="45%" />
          <Skeleton width="80%" />
        </Stack>
      </Row>
      <Skeleton shape="block" height="5rem" />
      <Row gap={4}>
        <Spinner size="sm" />
        <Spinner />
        <Spinner size="lg" />
        <Text tone="muted">Loading requests</Text>
      </Row>
      <Progress value={62} label="Budget used" />
      <Progress value={92} tone="danger" label="Storage used" />
    </Stack>
  );
}
