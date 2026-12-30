import {
  Avatar,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  Link,
  Row,
  Stack,
  Text,
} from '@kit';

export default function Example() {
  return (
    <HoverCard defaultOpen>
      <HoverCardTrigger asChild>
        <Link>Jonas Berg</Link>
      </HoverCardTrigger>
      <HoverCardContent align="start">
        <Row>
          <Avatar name="Jonas Berg" size="lg" />
          <Stack gap={0}>
            <Text weight="medium">Jonas Berg</Text>
            <Text size="sm" tone="muted">
              Workplace lead, Oslo
            </Text>
          </Stack>
        </Row>
      </HoverCardContent>
    </HoverCard>
  );
}
