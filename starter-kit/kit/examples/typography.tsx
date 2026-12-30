import { Code, Heading, Kbd, Link, Prose, Row, Stack, Text } from '@kit';

export default function Example() {
  return (
    <Stack gap={5}>
      <Heading level={1} size="display">
        Plans that hold
      </Heading>
      <Heading level={2}>A heading for a page</Heading>
      <Heading level={3} font="serif">
        A quieter heading in the serif
      </Heading>
      <Text size="body">
        Body text for a page, with a <Link>link inside it</Link> and some <Code>inline code</Code>.
      </Text>
      <Text tone="muted">Interface text in the muted tone, for what supports the main line.</Text>
      <Row gap={2}>
        <Text size="sm">Search</Text>
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
        <Link variant="quiet">A quiet link</Link>
      </Row>
      <Prose>
        <h2>For reading</h2>
        <p>Longer text sits in Prose, set in the serif at a comfortable width.</p>
        <ul>
          <li>Lists are styled</li>
          <li>So are quotes</li>
        </ul>
        <blockquote>Say the decision first, then the reasons.</blockquote>
      </Prose>
    </Stack>
  );
}
