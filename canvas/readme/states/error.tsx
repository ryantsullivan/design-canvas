import {
  Brand,
  Heading,
  Icon,
  IconButton,
  Screen,
  Stack,
  TopBar,
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
} from '@kit';

export default function LoadingFailed() {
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
        <Alert tone="danger">
          <AlertTitle>The requests did not load</AlertTitle>
          <AlertDescription>
            Nothing is lost. Check your connection, then try again.
          </AlertDescription>
        </Alert>
        <Button size="lg" block>
          Try again
        </Button>
      </Stack>
    </Screen>
  );
}
