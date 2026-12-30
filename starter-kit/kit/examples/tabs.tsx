import { Stack, Tabs, TabsContent, TabsList, TabsTrigger, Text } from '@kit';

export default function Example() {
  return (
    <Stack gap={6}>
      <Tabs defaultValue="open">
        <TabsList>
          <TabsTrigger value="open">Open</TabsTrigger>
          <TabsTrigger value="done">Done</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
        </TabsList>
        <TabsContent value="open">
          <Text tone="muted">Three requests are open.</Text>
        </TabsContent>
        <TabsContent value="done">
          <Text tone="muted">Forty requests are done.</Text>
        </TabsContent>
        <TabsContent value="rules">
          <Text tone="muted">Requests over $5,000 need two approvals.</Text>
        </TabsContent>
      </Tabs>
      <Tabs defaultValue="week">
        <TabsList variant="segmented">
          <TabsTrigger value="day">Day</TabsTrigger>
          <TabsTrigger value="week">Week</TabsTrigger>
          <TabsTrigger value="month">Month</TabsTrigger>
        </TabsList>
        <TabsContent value="day">Today</TabsContent>
        <TabsContent value="week">This week</TabsContent>
        <TabsContent value="month">This month</TabsContent>
      </Tabs>
    </Stack>
  );
}
