import { Breadcrumb, BreadcrumbItem, Pagination, Stack, Step, Stepper } from '@kit';

export default function Example() {
  return (
    <Stack gap={6}>
      <Breadcrumb>
        <BreadcrumbItem href="#">Requests</BreadcrumbItem>
        <BreadcrumbItem href="#">Equipment</BreadcrumbItem>
        <BreadcrumbItem>New laptop for Sam</BreadcrumbItem>
      </Breadcrumb>
      <Stepper>
        <Step state="done">Details</Step>
        <Step state="current">Approver</Step>
        <Step>Review</Step>
      </Stepper>
      <Pagination page={4} pages={12} />
    </Stack>
  );
}
