import {
  Badge,
  Button,
  DescriptionItem,
  DescriptionList,
  DescriptionTerm,
  DescriptionValue,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Sheet,
  SheetContent,
} from '@kit';

export default function Example() {
  return (
    <Sheet defaultOpen>
      <SheetContent>
        <DialogHeader>
          <DialogTitle>New laptop for Sam</DialogTitle>
          <DialogDescription>Asked by Jonas Berg, 3 days ago</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <DescriptionList>
            <DescriptionItem>
              <DescriptionTerm>Cost</DescriptionTerm>
              <DescriptionValue>$1,840.00</DescriptionValue>
            </DescriptionItem>
            <DescriptionItem>
              <DescriptionTerm>Type</DescriptionTerm>
              <DescriptionValue>
                <Badge variant="outline">Equipment</Badge>
              </DescriptionValue>
            </DescriptionItem>
          </DescriptionList>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary">Decline</Button>
          <Button>Approve</Button>
        </DialogFooter>
      </SheetContent>
    </Sheet>
  );
}
