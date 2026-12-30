import { AspectRatio, Card, CardContent, Grid, Image, Row, Separator, Stack, Text } from '@kit';
import photo from './hills.svg';

export default function Example() {
  return (
    <Stack gap={5}>
      <Row justify="between">
        <Text weight="medium">Places to work</Text>
        <Row gap={2}>
          <Text tone="muted">12 rooms</Text>
          <Separator orientation="vertical" />
          <Text tone="muted">3 floors</Text>
        </Row>
      </Row>
      <Separator />
      <Grid minColumn="12rem" gap={4}>
        <AspectRatio ratio={4 / 3}>
          <Image src={photo} alt="Hills behind the north building" />
        </AspectRatio>
        <Card>
          <CardContent>Second column</CardContent>
        </Card>
        <Card>
          <CardContent>Third column</CardContent>
        </Card>
      </Grid>
    </Stack>
  );
}
