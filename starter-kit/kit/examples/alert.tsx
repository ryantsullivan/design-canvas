import { Alert, AlertDescription, AlertTitle, Stack } from '@kit';

export default function Example() {
  return (
    <Stack gap={3}>
      <Alert>
        <AlertTitle>Requests close on Friday</AlertTitle>
        <AlertDescription>Anything sent later waits for next month.</AlertDescription>
      </Alert>
      <Alert tone="success">
        <AlertTitle>Your request was approved</AlertTitle>
      </Alert>
      <Alert tone="warning">
        <AlertTitle>The budget is nearly used</AlertTitle>
        <AlertDescription>$1,200 is left for this quarter.</AlertDescription>
      </Alert>
      <Alert tone="danger">
        <AlertTitle>The request was not sent</AlertTitle>
        <AlertDescription>Check the connection, then send it again.</AlertDescription>
      </Alert>
    </Stack>
  );
}
