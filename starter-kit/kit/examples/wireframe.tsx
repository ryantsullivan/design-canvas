import {
  Annotation,
  Block,
  Button,
  Card,
  CardContent,
  Grid,
  Heading,
  Input,
  Placeholder,
  Row,
  Stack,
  TextLines,
} from '@kit';

export default function Example() {
  return (
    <div data-fidelity="wireframe" style={{ padding: 'var(--space-5)' }}>
      <Stack gap={5}>
        <Row justify="between">
          <Heading level={2} size="h3">
            Product page
          </Heading>
          <Row>
            <Input aria-label="Search" placeholder="Search" style={{ width: 200 }} />
            <Button>Add to basket</Button>
          </Row>
        </Row>
        <Grid columns={2} gap={5}>
          <Placeholder ratio={4 / 3} label="Product photo" />
          <Stack>
            <TextLines size="title" lines={1} />
            <TextLines lines={4} />
            <Block label="Sizes and colours" height="6rem">
              <Annotation number={1}>Only what is in stock can be picked.</Annotation>
            </Block>
            <TextLines size="small" lines={2} />
          </Stack>
        </Grid>
        <Grid columns={3}>
          {[1, 2, 3].map((n) => (
            <Card key={n}>
              <CardContent>
                <Stack gap={3}>
                  <Placeholder height="5rem" />
                  <TextLines lines={2} />
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Grid>
      </Stack>
    </div>
  );
}
