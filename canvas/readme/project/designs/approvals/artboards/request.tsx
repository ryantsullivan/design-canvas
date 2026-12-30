import {
  Avatar,
  Brand,
  Breadcrumb,
  BreadcrumbItem,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DescriptionItem,
  DescriptionList,
  DescriptionTerm,
  DescriptionValue,
  Grid,
  Heading,
  Icon,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Nav,
  NavItem,
  NavLabel,
  Row,
  Screen,
  ScreenMain,
  ScreenSplit,
  SegmentedBar,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  Stack,
  Stat,
  Text,
} from '@kit';

const budget = [
  { label: 'Spent', value: 12000 },
  { label: 'This request', value: 1840 },
  { label: 'Left', value: 6160 },
];

export default function Request() {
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
          <Breadcrumb>
            <BreadcrumbItem href="#" data-dc-id="back">
              Waiting for you
            </BreadcrumbItem>
            <BreadcrumbItem>New laptop for Sam</BreadcrumbItem>
          </Breadcrumb>
          <Row justify="between">
            <Stack gap={0}>
              <Heading level={1} size="h3">
                New laptop for Sam
              </Heading>
              <Text tone="muted">Asked by Jonas Berg, 3 days ago</Text>
            </Stack>
            <Row gap={2}>
              <Button variant="secondary">Ask a question</Button>
              <Button data-dc-id="approve">
                <Icon name="check" />
                Approve $1,840.00
              </Button>
            </Row>
          </Row>
          <Grid columns={2} gap={5}>
            <Card>
              <CardHeader>
                <CardTitle>What it is for</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={5}>
                  <Text>
                    Sam starts on Monday 11 January and needs a laptop that runs the drawing tools.
                    The one that Lea handed back is too old to repair.
                  </Text>
                  <DescriptionList>
                    <DescriptionItem>
                      <DescriptionTerm>Type</DescriptionTerm>
                      <DescriptionValue>Equipment</DescriptionValue>
                    </DescriptionItem>
                    <DescriptionItem>
                      <DescriptionTerm>Needed by</DescriptionTerm>
                      <DescriptionValue>8 January 2027</DescriptionValue>
                    </DescriptionItem>
                    <DescriptionItem>
                      <DescriptionTerm>Paid from</DescriptionTerm>
                      <DescriptionValue>Design team budget</DescriptionValue>
                    </DescriptionItem>
                  </DescriptionList>
                </Stack>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Design team budget</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={5}>
                  <Stat
                    label="Left after this request"
                    value="$6,160.00"
                    delta="Of $20,000.00 for the quarter"
                    trend="flat"
                  />
                  <SegmentedBar label="Design team budget for the quarter" parts={budget} />
                </Stack>
              </CardContent>
            </Card>
          </Grid>
          <Card style={{ paddingBlock: 0, gap: 0 }}>
            <ItemGroup>
              <Item>
                <ItemMedia>
                  <Avatar name="Mei Tanaka" />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>Mei Tanaka asked: is a refurbished one all right?</ItemTitle>
                  <ItemDescription>Yesterday at 16:20</ItemDescription>
                </ItemContent>
              </Item>
              <Item>
                <ItemMedia>
                  <Avatar name="Jonas Berg" />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>
                    Jonas Berg answered: yes, if it comes with two years of cover.
                  </ItemTitle>
                  <ItemDescription>Today at 9:05</ItemDescription>
                </ItemContent>
              </Item>
            </ItemGroup>
          </Card>
        </ScreenMain>
      </ScreenSplit>
    </Screen>
  );
}
