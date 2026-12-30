import {
  Avatar,
  Badge,
  Brand,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Grid,
  Heading,
  Icon,
  IconButton,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  LineChart,
  Nav,
  NavItem,
  NavLabel,
  Row,
  Screen,
  ScreenMain,
  ScreenSplit,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  Stack,
  Stat,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Text,
} from '@kit';

const requests = [
  { title: 'New laptop for Sam', by: 'Jonas Berg', type: 'Equipment', cost: '$1,840.00', days: 3 },
  { title: 'Conference in May', by: 'Mei Tanaka', type: 'Travel', cost: '$960.50', days: 1 },
  {
    title: 'Meeting room screen',
    by: 'Tunde Okafor',
    type: 'Equipment',
    cost: '$2,210.00',
    days: 1,
  },
];
const spend = [
  { month: 'Jan', spent: 18200 },
  { month: 'Feb', spent: 24100 },
  { month: 'Mar', spent: 21900 },
  { month: 'Apr', spent: 36400 },
  { month: 'May', spent: 31800 },
  { month: 'Jun', spent: 48200 },
];

export default function Inbox() {
  return (
    <Screen>
      <ScreenSplit>
        <Sidebar>
          <SidebarHeader>
            <Brand>
              <Icon name="layers" size="lg" />
              Fernhill
            </Brand>
          </SidebarHeader>
          <SidebarContent>
            <Nav>
              <NavItem icon="inbox" active badge="3">
                Waiting for you
              </NavItem>
              <NavItem icon="file-text">My requests</NavItem>
              <NavItem icon="history">Decided</NavItem>
              <NavLabel>Workplace</NavLabel>
              <NavItem icon="wallet">Budgets</NavItem>
              <NavItem icon="users">People</NavItem>
              <NavItem icon="settings">Settings</NavItem>
            </Nav>
          </SidebarContent>
          <SidebarFooter>
            <Item style={{ padding: 'var(--space-2)' }}>
              <ItemMedia>
                <Avatar name="Amara Diallo" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>Amara Diallo</ItemTitle>
                <ItemDescription>Operations</ItemDescription>
              </ItemContent>
            </Item>
          </SidebarFooter>
        </Sidebar>
        <ScreenMain>
          <Row justify="between">
            <Stack gap={0}>
              <Heading level={1} size="h3">
                Waiting for you
              </Heading>
              <Text tone="muted">Three requests, oldest first</Text>
            </Stack>
            <Row gap={2}>
              <Button variant="secondary">
                <Icon name="list-filter" />
                Filter
              </Button>
              <Button data-dc-id="new-request">
                <Icon name="plus" />
                New request
              </Button>
            </Row>
          </Row>
          <Card style={{ paddingBlock: 0 }}>
            <Table label="Requests waiting for you">
              <TableHeader>
                <TableRow>
                  <TableHead>Request</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Waiting</TableHead>
                  <TableHead numeric>Cost</TableHead>
                  <TableHead aria-label="Actions" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((r) => (
                  <TableRow key={r.title}>
                    <TableCell>
                      <Text weight="medium">{r.title}</Text>
                      <Text size="sm" tone="muted">
                        {r.by}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{r.type}</Badge>
                    </TableCell>
                    <TableCell>{r.days === 1 ? '1 day' : `${r.days} days`}</TableCell>
                    <TableCell numeric>{r.cost}</TableCell>
                    <TableCell numeric>
                      <Row gap={1} justify="end">
                        <Button data-dc-id="review" size="sm" variant="secondary">
                          Review
                        </Button>
                        <IconButton icon="ellipsis" label={`More for ${r.title}`} size="sm" />
                      </Row>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Grid columns={2} gap={5}>
            <Card>
              <CardHeader>
                <CardTitle>Approved spending</CardTitle>
              </CardHeader>
              <CardContent>
                <LineChart
                  area
                  label="Approved spending by month"
                  format="usd"
                  height={190}
                  data={spend}
                  x="month"
                  series={[{ key: 'spent', label: 'Approved' }]}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>This month</CardTitle>
              </CardHeader>
              <CardContent>
                <Grid columns={2}>
                  <Stat
                    label="Time to decide"
                    value="1.8 days"
                    delta="0.4 days faster"
                    trend="down"
                    tone="success"
                  />
                  <Stat label="Decided" value="52" delta="5 more than May" trend="up" />
                </Grid>
              </CardContent>
            </Card>
          </Grid>
        </ScreenMain>
      </ScreenSplit>
    </Screen>
  );
}
