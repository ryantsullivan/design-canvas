import { Icon, Row } from '@kit';

export default function Example() {
  return (
    <Row gap={4}>
      <Icon name="inbox" size="sm" />
      <Icon name="inbox" />
      <Icon name="inbox" size="lg" />
      <Icon name="shield-check" size="xl" label="Protected" />
    </Row>
  );
}
