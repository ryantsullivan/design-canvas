import {
  Avatar,
  AvatarGroup,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Grid,
  Text,
} from '@kit';

export default function Example() {
  return (
    <Grid minColumn="15rem">
      <Card>
        <CardHeader>
          <CardTitle>Team offsite</CardTitle>
          <CardDescription>Two days in Porto for 14 people</CardDescription>
          <CardAction>
            <Badge tone="warning">Waiting</Badge>
          </CardAction>
        </CardHeader>
        <CardContent>
          <AvatarGroup>
            <Avatar name="Amara Diallo" />
            <Avatar name="Jonas Berg" />
            <Avatar name="Mei Tanaka" />
          </AvatarGroup>
        </CardContent>
        <CardFooter>
          <Button size="sm">Approve</Button>
          <Button size="sm" variant="secondary">
            Ask a question
          </Button>
        </CardFooter>
      </Card>
      <Card variant="raised" interactive>
        <CardHeader>
          <CardTitle>Raised</CardTitle>
          <CardDescription>For the one card that leads</CardDescription>
        </CardHeader>
      </Card>
      <Card variant="quiet">
        <CardContent>
          <Text tone="muted">Quiet, for notes beside the main content.</Text>
        </CardContent>
      </Card>
    </Grid>
  );
}
