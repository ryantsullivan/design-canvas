import {
  Avatar,
  Brand,
  Button,
  EmptyState,
  EmptyStateActions,
  EmptyStateDescription,
  EmptyStateIcon,
  EmptyStateTitle,
  Icon,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Nav,
  NavItem,
  NavLabel,
  Screen,
  ScreenMain,
  ScreenSplit,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  Stack,
} from '@kit';

export default function Approved() {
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
              <NavItem icon="inbox" active badge="2">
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
          <Stack gap={6} align="center" style={{ marginBlock: 'auto' }}>
            <EmptyState>
              <EmptyStateIcon name="circle-check" />
              <EmptyStateTitle>Approved</EmptyStateTitle>
              <EmptyStateDescription>
                Jonas has been told, and the laptop is ordered for 8 January. Two requests still
                wait for you.
              </EmptyStateDescription>
              <EmptyStateActions>
                <Button>Review the next one</Button>
                <Button variant="ghost" data-dc-id="done">
                  Back to the list
                </Button>
              </EmptyStateActions>
            </EmptyState>
          </Stack>
        </ScreenMain>
      </ScreenSplit>
    </Screen>
  );
}
